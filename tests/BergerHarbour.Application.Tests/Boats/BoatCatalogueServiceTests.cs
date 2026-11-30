using BergerHarbour.Application.Boats;
using BergerHarbour.Application.Tests.Support;

namespace BergerHarbour.Application.Tests.Boats;

public class BoatCatalogueServiceTests
{
    private readonly ApplicationHarness h = new();

    [Fact]
    public async Task A_boats_public_addons_never_include_the_Miscellaneous_addon()
    {
        var boat = await h.Get<BoatCatalogueService>().GetAsync("pacific-blue");
        Assert.NotEmpty(boat.Addons);
        Assert.DoesNotContain(boat.Addons, a => a.Id == "miscellaneous");
        Assert.Equal(h.Db.Addons.All.Count(a => a.IsActive) - 1, boat.Addons.Count);
    }
}
