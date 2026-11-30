namespace BergerHarbour.Application.Bookings.Dtos;

/// <summary>
/// A booking's add-on line as staff save it: no id means a new line. <see cref="Name"/> is used only on Miscellaneous add-on lines,
/// where it is required; other lines keep the add-on's name.
/// </summary>
public sealed record StaffAddonLineInput(
    string? Id,
    string AddonId,
    int Quantity,
    decimal? UnitPrice,
    string? Name = null);
