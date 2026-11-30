using BergerHarbour.Application.Boats;
using BergerHarbour.Application.Boats.Dtos;
using BergerHarbour.Application.Tests.Support;
using BergerHarbour.Domain.Shared;

namespace BergerHarbour.Application.Tests.Boats;

public class BoatServiceTests
{
    private readonly ApplicationHarness h = new();

    private static SaveBoatRequest SaveRequest(AdminBoat b, IReadOnlyList<string> allowed) =>
        new(b.Name, b.Slug, b.Berth, b.AdultBeds, b.KidsBeds, b.BeddingDescription, b.SecurityBond, b.DepositAmount, b.ImageUrl, b.HasSpa,
            b.IsPetFriendly, b.IsActive, b.Rates, allowed, b.Version);

    [Fact]
    public async Task A_boat_save_including_the_Miscellaneous_addon_is_rejected()
    {
        var service = h.Get<BoatService>();
        var boat = await service.GetAsync(h.Boat("pacific-blue").Id.Value);
        Assert.DoesNotContain("miscellaneous", boat.AllowedAddonIds);
        var e = await Assert.ThrowsAsync<DomainValidationException>(() =>
            service.UpdateAsync(boat.Id, SaveRequest(boat, [.. boat.AllowedAddonIds, "miscellaneous"])));
        Assert.True(e.Errors.Has("allowedAddonIds"));
        Assert.DoesNotContain(new Domain.Settings.AddonId("miscellaneous"), h.Boat("pacific-blue").AllowedAddonIds);
    }
}
