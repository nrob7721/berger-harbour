using System.Globalization;
using BergerHarbour.Domain.BookingDrafts;
using BergerHarbour.Domain.Boats;
using BergerHarbour.Domain.Customers;
using BergerHarbour.Domain.Shared;

namespace BergerHarbour.Domain.Bookings;

/// <summary>A house boat booking: an online hold that becomes Active when its deposit is paid, or a staff booking.</summary>
public sealed class Booking : AggregateRoot
{
    public const string SameSecondaryMobileError = "The secondary mobile can't be the same as the mobile.";

    private List<AddonLine> addonLines = [];
    private List<Payment> payments = [];
    private List<string> removedStripePaymentIntentIds = [];
    private List<SentNotification> sentNotifications = [];

    private Booking(BookingId id, BoatId boatId, DateTimeOffset createdDate, string paymentLinkTokenHash)
    {
        Id = id;
        BoatId = boatId;
        CreatedDate = createdDate;
        ModifiedDate = createdDate;
        PaymentLinkTokenHash = paymentLinkTokenHash;
        CheckInTime = Sydney.StandardCheckIn;
        CheckOutTime = Sydney.StandardCheckOut;
    }

    public BookingId Id { get; }

    public BookingReference? Reference { get; private set; }

    public BookingCreator CreatedBy { get; private set; }

    public bool IsStandby { get; private set; }

    public BookingStatus Status { get; private set; }

    public DateTimeOffset? ActivatedAt { get; private set; }

    public CustomerId? CustomerId { get; private set; }

    public CustomerDetails? CustomerDetails { get; private set; }

    public BookingDraftId? BookingDraftId { get; private set; }

    public BoatId BoatId { get; private set; }

    public PeriodType PeriodType { get; private set; }

    public StayRange Stay { get; private set; }

    public int NumberOfAdults { get; private set; }

    public int NumberOfChildren { get; private set; }

    public TimeOnly CheckInTime { get; private set; }

    public TimeOnly CheckOutTime { get; private set; }

    public string? BookingComments { get; private set; }

    /// <summary>Staff-entered only; empty when the booking is created. Belongs to this booking, never to the customer (§7.3).</summary>
    public MobileNumber? SecondaryMobileNumber { get; private set; }

    public decimal HirePrice { get; private set; }

    public decimal DepositAmount { get; private set; }

    public PaymentScheduleType PaymentSchedule { get; private set; }

    public IReadOnlyList<AddonLine> AddonLines => addonLines;

    public IReadOnlyList<Payment> Payments => payments;

    /// <summary>PaymentIntent ids of Stripe payments staff removed. A webhook for one never records it again (§8.3).</summary>
    public IReadOnlyList<string> RemovedStripePaymentIntentIds => removedStripePaymentIntentIds;

    public DateTimeOffset? HoldExpiresAt { get; private set; }

    public string? StripeCheckoutSessionId { get; private set; }

    public RoomingWarningAcceptance? RoomingWarningAcceptance { get; private set; }

    public DateTimeOffset? TermsAcceptedAt { get; private set; }

    /// <summary>SHA-256 of the payment link token.</summary>
    public string PaymentLinkTokenHash { get; }

    public IReadOnlyList<SentNotification> SentNotifications => sentNotifications;

    public DateTimeOffset CreatedDate { get; }

    public DateTimeOffset ModifiedDate { get; private set; }

    public DateOnly StartDate => Stay.Start;

    public DateOnly EndDate => Stay.End;

    public int NumberOfGuests => NumberOfAdults + NumberOfChildren;

    /// <summary>Hire price plus every add-on line that has a price; unpriced lines are excluded until staff price them.</summary>
    public decimal TotalPrice => HirePrice + addonLines.Sum(l => l.LineTotal ?? 0m);

    public decimal AmountPaid => payments.Sum(p => p.Amount);

    public decimal AmountOwing => Math.Max(0m, TotalPrice - AmountPaid);

    public PaymentStatus PaymentStatus =>
        AmountPaid == 0m ? PaymentStatus.Outstanding
        : AmountPaid >= TotalPrice ? PaymentStatus.FullyPaid
        : AmountPaid == DepositAmount ? PaymentStatus.DepositPaid
        : PaymentStatus.PartPaid;

    /// <summary>Is the booking one that sends customer emails (Active and not a stand-by)?</summary>
    public bool IsNotifiable => Status == BookingStatus.Active && !IsStandby;

    /// <summary>A PendingPayment hold that the customer has started paying for.</summary>
    public bool IsHold => Status == BookingStatus.PendingPayment;

    /// <summary>
    /// The booking's activation (§7.6), which payment milestones are never due before and payment emails are measured from:
    /// when the booking became Active, or <paramref name="now"/> while it isn't Active yet (a hold or an Expired booking).
    /// </summary>
    public DateTimeOffset ActivationAnchor(DateTimeOffset now) => ActivatedAt ?? now;

    /// <summary>
    /// The online checkout amount, min(deposit, hire price). Also the least the payments on an Expired booking must total
    /// for a staff save to confirm it (§7.3).
    /// </summary>
    public decimal CheckoutAmount => PaymentScheduleService.CheckoutAmount(DepositAmount, HirePrice);

    /// <summary>
    /// Is this an Expired booking whose payments reach the checkout amount? A staff save that leaves it so confirms it
    /// (§7.3): it is activated in the same transaction.
    /// </summary>
    public bool IsReadyForStaffConfirmation => Status == BookingStatus.Expired && AmountPaid > 0m && AmountPaid >= CheckoutAmount;

    /// <summary>
    /// Staff add and remove payments on Active, Cancelled, Superseded and Expired bookings (§7.3); a PendingPayment hold
    /// takes none.
    /// </summary>
    public bool AcceptsStaffPaymentChanges =>
        Status is BookingStatus.Active or BookingStatus.Cancelled or BookingStatus.Superseded or BookingStatus.Expired;

    /// <summary>Starts a PendingPayment hold. No customer is created and no reference is assigned yet.</summary>
    public static Booking CreateOnlineHold(BookingId id, OnlineHold hold, DateTimeOffset now)
    {
        var booking = new Booking(id, hold.BoatId, now, hold.PaymentLinkTokenHash)
        {
            CreatedBy = BookingCreator.Customer,
            Status = BookingStatus.PendingPayment,
            BookingDraftId = hold.DraftId,
            CustomerDetails = hold.CustomerDetails,
            PeriodType = hold.PeriodType,
            Stay = hold.Stay,
            HirePrice = hold.HirePrice,
            DepositAmount = hold.DepositAmount,
            PaymentSchedule = hold.PaymentSchedule,
            RoomingWarningAcceptance = hold.RoomingWarningAcceptance,
            TermsAcceptedAt = hold.TermsAcceptedAt,
            HoldExpiresAt = hold.HoldExpiresAt,
            addonLines = hold.AddonLines.ToList(),
        };
        booking.SetGuests(hold.NumberOfAdults, hold.NumberOfChildren);
        return booking;
    }

    /// <summary>A staff booking: Active immediately, with its reference and ActivatedAt set at creation.</summary>
    public static Booking CreateByStaff(
        BookingId id, BookingReference reference, CustomerId customerId, StaffBookingDetails details, decimal depositAmount,
        string paymentLinkTokenHash, DateTimeOffset now)
    {
        var booking = new Booking(id, details.BoatId, now, paymentLinkTokenHash)
        {
            CreatedBy = BookingCreator.SystemUser,
            Status = BookingStatus.Active,
            Reference = reference,
            ActivatedAt = now,
            CustomerId = customerId,
            DepositAmount = depositAmount,
        };
        booking.Apply(details);
        return booking;
    }

    public static Booking Rehydrate(BookingState s)
    {
        var booking = new Booking(s.Id, s.BoatId, s.CreatedDate, s.PaymentLinkTokenHash)
        {
            Reference = s.Reference,
            CreatedBy = s.CreatedBy,
            IsStandby = s.IsStandby,
            Status = s.Status,
            ActivatedAt = s.ActivatedAt,
            CustomerId = s.CustomerId,
            CustomerDetails = s.CustomerDetails,
            BookingDraftId = s.BookingDraftId,
            PeriodType = s.PeriodType,
            Stay = s.Stay,
            NumberOfAdults = s.NumberOfAdults,
            NumberOfChildren = s.NumberOfChildren,
            CheckInTime = s.CheckInTime,
            CheckOutTime = s.CheckOutTime,
            BookingComments = s.BookingComments,
            SecondaryMobileNumber = s.SecondaryMobileNumber,
            HirePrice = s.HirePrice,
            DepositAmount = s.DepositAmount,
            PaymentSchedule = s.PaymentSchedule,
            addonLines = s.AddonLines.ToList(),
            payments = s.Payments.ToList(),
            removedStripePaymentIntentIds = s.RemovedStripePaymentIntentIds.ToList(),
            HoldExpiresAt = s.HoldExpiresAt,
            StripeCheckoutSessionId = s.StripeCheckoutSessionId,
            RoomingWarningAcceptance = s.RoomingWarningAcceptance,
            TermsAcceptedAt = s.TermsAcceptedAt,
            sentNotifications = s.SentNotifications.ToList(),
            ModifiedDate = s.ModifiedDate,
        };
        booking.SetPersistedVersion(s.Version);
        return booking;
    }

    /// <summary>
    /// Does this booking block its boat's dates? Non-stand-by Active bookings, and non-stand-by holds that haven't expired.
    /// </summary>
    public bool BlocksAvailability(DateTimeOffset now) =>
        !IsStandby && (Status == BookingStatus.Active || (Status == BookingStatus.PendingPayment && HoldExpiresAt > now));

    public bool HasSentNotification(string key) => sentNotifications.Any(n => n.Key == key);

    public void RecordNotificationSent(string key, DateTimeOffset at)
    {
        if (!HasSentNotification(key))
        {
            sentNotifications.Add(new SentNotification(key, at));
        }
    }

    public void AttachCheckoutSession(string sessionId)
    {
        StripeCheckoutSessionId = sessionId;
    }

    /// <summary>Has this PaymentIntent been recorded on the booking, or recorded and then removed by staff?</summary>
    public bool KnowsPaymentIntent(string paymentIntentId) =>
        payments.Any(p => p.StripePaymentIntentId == paymentIntentId) || removedStripePaymentIntentIds.Contains(paymentIntentId);

    /// <summary>
    /// Records a payment. Idempotent on the Stripe PaymentIntent id: returns false if it was already recorded, or recorded
    /// and then removed by staff.
    /// </summary>
    public bool RecordPayment(Payment payment, DateTimeOffset now)
    {
        if (payment.Amount <= 0)
        {
            throw new DomainValidationException("amount", "The amount must be more than $0.");
        }

        if (payment.StripePaymentIntentId is { } intent && KnowsPaymentIntent(intent))
        {
            return false;
        }

        if (payment.Method == PaymentMethod.Manual)
        {
            EnsureManualPaymentDate(payment, now);
        }

        payments.Add(payment);
        ModifiedDate = now;
        return true;
    }

    /// <summary>Assigns the reference once; it never changes afterwards.</summary>
    public void AssignReference(BookingReference reference)
    {
        Reference ??= reference;
    }

    /// <summary>
    /// Activation: the deposit was paid on a PendingPayment hold (or on one that lapsed while its dates stayed free), or a
    /// staff save confirmed an Expired booking (§7.3) → Active. Sets ActivatedAt.
    /// </summary>
    public void ActivateFromDeposit(DateTimeOffset now)
    {
        if (Status is not (BookingStatus.PendingPayment or BookingStatus.Expired))
        {
            throw new InvalidOperationException($"A {Status} booking can't be activated from a deposit.");
        }

        if (Reference is null)
        {
            throw new InvalidOperationException("A booking needs its reference before it becomes Active.");
        }

        Status = BookingStatus.Active;
        ActivatedAt ??= now;
        HoldExpiresAt = null;
        ModifiedDate = now;
    }

    /// <summary>Links the customer created or updated from <see cref="CustomerDetails"/> on activation.</summary>
    public void AttachCustomer(CustomerId customerId, DateTimeOffset now)
    {
        CustomerId = customerId;
        ModifiedDate = now;
    }

    /// <summary>Is this a PendingPayment hold whose <see cref="HoldExpiresAt"/> has passed?</summary>
    public bool IsLapsedHold(DateTimeOffset now) => Status == BookingStatus.PendingPayment && HoldExpiresAt <= now;

    /// <summary>A lapsed hold becomes Expired. Reads apply this without saving; writes save it with their change.</summary>
    public void ExpireIfLapsed(DateTimeOffset now)
    {
        if (IsLapsedHold(now))
        {
            Expire(now);
        }
    }

    /// <summary>
    /// An Expired booking never holds a part-payment (§7.3): after a staff save its payments total either nothing or at
    /// least the checkout amount, with the deposit and hire price as the save stores them.
    /// </summary>
    public void EnsureNoExpiredPartPayment()
    {
        if (Status == BookingStatus.Expired && AmountPaid > 0m && AmountPaid < CheckoutAmount)
        {
            throw new DomainValidationException("payments",
                $"To activate this booking, record at least ${CheckoutAmount.ToString("N2", CultureInfo.InvariantCulture)}.");
        }
    }

    /// <summary>
    /// Staff edit an Expired booking's contact details, address and customer comments (§7.3). They are saved to the
    /// <see cref="CustomerDetails"/> snapshot; no Customer is created or changed until the booking is confirmed.
    /// </summary>
    public void UpdateCustomerDetailsByStaff(CustomerDetails details, DateTimeOffset now)
    {
        if (Status != BookingStatus.Expired)
        {
            throw new InvalidOperationException($"A {Status} booking's contact details are saved to its Customer.");
        }

        CustomerDetails = details with
        {
            CustomerComments = string.IsNullOrWhiteSpace(details.CustomerComments) ? null : details.CustomerComments.Trim(),
        };
        ModifiedDate = now;
    }

    /// <summary>PendingPayment → Expired (hold lapsed, Stripe session expired, or released from the Payment step).</summary>
    public void Expire(DateTimeOffset now)
    {
        if (Status == BookingStatus.Expired)
        {
            return;
        }

        if (Status != BookingStatus.PendingPayment)
        {
            throw new InvalidOperationException($"A {Status} booking can't expire.");
        }

        Status = BookingStatus.Expired;
        ModifiedDate = now;
    }

    /// <summary>Active → Cancelled (staff). Refunds are made in the Stripe dashboard.</summary>
    public void Cancel(DateTimeOffset now)
    {
        if (Status != BookingStatus.Active)
        {
            throw new DomainValidationException("status", "Only an Active booking can be cancelled.");
        }

        Status = BookingStatus.Cancelled;
        ModifiedDate = now;
    }

    /// <summary>Cancelled → Active (staff). The caller checks availability first.</summary>
    public void Reactivate(DateTimeOffset now)
    {
        if (Status != BookingStatus.Cancelled)
        {
            throw new DomainValidationException("status", "Only a Cancelled booking can be made Active again.");
        }

        Status = BookingStatus.Active;
        ModifiedDate = now;
    }

    /// <summary>
    /// The staff's payments for the booking (§7.3, §8.2): <paramref name="keptIds"/> are the existing payments that stay,
    /// unchanged; every other existing payment is removed, and <paramref name="added"/> are new manual payments. A removed
    /// Stripe payment's PaymentIntent id is remembered. The status never changes. Returns the payments added.
    /// </summary>
    public IReadOnlyList<Payment> ChangePaymentsByStaff(IReadOnlyCollection<string> keptIds, IReadOnlyList<Payment> added, DateTimeOffset now)
    {
        var removed = payments.Where(p => !keptIds.Contains(p.Id)).ToList();
        if (removed.Count == 0 && added.Count == 0)
        {
            return [];
        }

        if (!AcceptsStaffPaymentChanges)
        {
            throw new BusinessRuleException(Status == BookingStatus.PendingPayment
                ? "This booking is waiting for the customer's online payment. Its payments can't be changed."
                : $"A {Status} booking's payments can't be changed.");
        }

        if (keptIds.Any(id => payments.All(p => p.Id != id)))
        {
            throw new DomainValidationException("payments", "A payment refers to a payment that isn't on this booking. Reload the booking.");
        }

        if (added.Any(p => p.Method != PaymentMethod.Manual))
        {
            throw new InvalidOperationException("Staff only add manual payments.");
        }

        // The date rule applies to every manual payment the booking keeps, not only the new ones.
        foreach (var payment in payments.Where(p => keptIds.Contains(p.Id)).Concat(added).Where(p => p.Method == PaymentMethod.Manual))
        {
            EnsureManualPaymentDate(payment, now);
        }

        removedStripePaymentIntentIds.AddRange(removed.Select(p => p.StripePaymentIntentId).OfType<string>()
            .Where(id => !removedStripePaymentIntentIds.Contains(id)));
        payments = payments.Where(p => keptIds.Contains(p.Id)).Concat(added).ToList();
        ModifiedDate = now;
        return added;
    }

    /// <summary>
    /// The deposit on a staff save (§7.3): it follows the boat (<paramref name="boatDeposit"/>, the boat's effective deposit as
    /// saved) unless the save keeps a payment the booking already had. Called before the save's payment changes, so a payment
    /// added in the same save doesn't stop it, and a save removing every payment sets it from the boat again.
    /// </summary>
    public void ResetDepositUnlessPaid(decimal boatDeposit, IReadOnlyCollection<string> keptPaymentIds)
    {
        if (payments.Any(p => keptPaymentIds.Contains(p.Id)))
        {
            return;
        }

        DepositAmount = boatDeposit;
    }

    /// <summary>
    /// The manual payment date rule (§7.3): on or after the booking's creation date and on or before today, both as Sydney
    /// dates. Stripe payments are dated by Stripe.
    /// </summary>
    public void EnsureManualPaymentDate(Payment payment, DateTimeOffset now) => EnsureManualPaymentDate(payment.Date, CreatedDate, now);

    /// <summary>The manual payment date rule for a booking created at <paramref name="bookingCreated"/>, with its error on <paramref name="field"/>.</summary>
    public static void EnsureManualPaymentDate(DateOnly date, DateTimeOffset bookingCreated, DateTimeOffset now, string field = "date")
    {
        var created = Sydney.DateOf(bookingCreated);
        if (date < created)
        {
            throw new DomainValidationException(field,
                $"The payment date can't be before the booking was created ({created.ToString("dd/MM/yyyy", CultureInfo.InvariantCulture)}).");
        }

        if (date > Sydney.DateOf(now))
        {
            throw new DomainValidationException(field, "The payment date can't be in the future.");
        }
    }

    /// <summary>Applies a status chosen by staff: only Active ↔ Cancelled can be chosen.</summary>
    public void ChangeStatusByStaff(BookingStatus status, DateTimeOffset now)
    {
        if (status == Status)
        {
            return;
        }

        switch (status)
        {
            case BookingStatus.Cancelled:
                Cancel(now);
                break;
            case BookingStatus.Active:
                Reactivate(now);
                break;
            default:
                throw new DomainValidationException("status", "Staff can only set a booking to Active or Cancelled.");
        }
    }

    /// <summary>Active stand-by → Superseded, when an Active non-stand-by booking overlaps it.</summary>
    public void Supersede(DateTimeOffset now)
    {
        if (!IsStandby || Status != BookingStatus.Active)
        {
            throw new InvalidOperationException("Only an Active stand-by booking can be superseded.");
        }

        Status = BookingStatus.Superseded;
        ModifiedDate = now;
    }

    /// <summary>
    /// Staff edits from the booking dialog. Prices are accepted as typed; totals are derived. A PendingPayment hold is
    /// read-only; an Expired booking is edited like any other and stays Expired (§7.3). A Superseded booking keeps its stand-by flag, and changing its boat or dates
    /// <b>reactivates</b> it as an Active stand-by (§7.3); the caller checks the new stay is free. Returns whether it was
    /// reactivated.
    /// </summary>
    public bool UpdateByStaff(StaffBookingDetails details, DateTimeOffset now)
    {
        EnsureEditableByStaff();
        var wasSuperseded = Status == BookingStatus.Superseded;
        if (wasSuperseded && !details.IsStandby)
        {
            throw new DomainValidationException("isStandby", "A superseded booking stays a stand-by. Change its boat or dates to reactivate it.");
        }

        var moved = details.BoatId != BoatId || details.Stay != Stay;
        Apply(details);
        ModifiedDate = now;
        if (wasSuperseded && moved)
        {
            Status = BookingStatus.Active;
            return true;
        }

        return false;
    }

    /// <summary>A PendingPayment hold can't be edited by staff, because the customer may still pay online (decision 36).</summary>
    public void EnsureEditableByStaff()
    {
        if (Status == BookingStatus.PendingPayment)
        {
            throw new BusinessRuleException("This booking is waiting for the customer's online payment and can't be edited.");
        }
    }

    /// <summary>The secondary mobile can't be the same number as the mobile (compared in E.164); only when both are filled (§7.1).</summary>
    public static void EnsureDistinctMobiles(MobileNumber? mobile, MobileNumber? secondaryMobile)
    {
        if (mobile is not null && mobile == secondaryMobile)
        {
            throw new DomainValidationException("secondaryMobile", SameSecondaryMobileError);
        }
    }

    private void Apply(StaffBookingDetails details)
    {
        if (details.HirePrice < 0)
        {
            throw new DomainValidationException("hirePrice", "Enter the hire price.");
        }

        SetGuests(details.NumberOfAdults, details.NumberOfChildren);
        BoatId = details.BoatId;
        PeriodType = details.PeriodType;
        Stay = details.Stay;
        CheckInTime = details.CheckInTime;
        CheckOutTime = details.CheckOutTime;
        IsStandby = details.IsStandby;
        BookingComments = string.IsNullOrWhiteSpace(details.BookingComments) ? null : details.BookingComments.Trim();
        SecondaryMobileNumber = details.SecondaryMobile;
        HirePrice = details.HirePrice;
        PaymentSchedule = details.PaymentSchedule;
        addonLines = details.AddonLines.ToList();
    }

    private void SetGuests(int adults, int children)
    {
        var errors = new ValidationErrors();
        if (adults < 1)
        {
            errors.Add("numberOfAdults", "At least 1 adult is required.");
        }

        if (children < 0)
        {
            errors.Add("numberOfChildren", "Children can't be negative.");
        }

        errors.ThrowIfAny();
        NumberOfAdults = adults;
        NumberOfChildren = children;
    }
}
