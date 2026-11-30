using BergerHarbour.Application.Seed;
using BergerHarbour.Application.Tests.Support;
using BergerHarbour.Domain.Settings;

namespace BergerHarbour.Application.Tests.Seed;

public class SeedServiceTests
{
    private readonly ApplicationHarness h = new();

    private Task SeedAgainAsync() => h.Get<SeedService>().SeedAsync(new SeedOptions(ApplicationHarness.StaffEmail, "02 4455 6677", "info@berger.test"));

    [Fact]
    public void The_seed_creates_the_Miscellaneous_addon_last_and_allows_it_on_no_boat()
    {
        var misc = h.Db.Addons.Get(AddonId.Miscellaneous)!;
        Assert.Equal("Miscellaneous", misc.Name);
        Assert.Equal(misc.Id, h.Db.Addons.All.MaxBy(a => a.SortOrder)!.Id);
        Assert.All(h.Db.Boats.All, b => Assert.DoesNotContain(AddonId.Miscellaneous, b.AllowedAddonIds));
        Assert.All(h.Db.Boats.All, b => Assert.Equal(h.Db.Addons.All.Count - 1, b.AllowedAddonIds.Count));
    }

    [Fact]
    public async Task The_seed_creates_the_Miscellaneous_addon_whenever_it_is_missing()
    {
        h.Db.Addons.Delete(AddonId.Miscellaneous);
        var others = h.Db.Addons.All.Count;
        await SeedAgainAsync();
        Assert.NotNull(h.Db.Addons.Get(AddonId.Miscellaneous));
        Assert.Equal(others + 1, h.Db.Addons.All.Count);
    }

    [Fact]
    public async Task Running_the_seed_again_changes_nothing()
    {
        var before = h.Db.Addons.All.Select(a => (a.Id, a.Name, a.SortOrder, a.Version)).ToList();
        var boats = h.Db.Boats.All.Select(b => (b.Id, b.Version)).ToList();
        await SeedAgainAsync();
        Assert.Equal(before, h.Db.Addons.All.Select(a => (a.Id, a.Name, a.SortOrder, a.Version)).ToList());
        Assert.Equal(boats, h.Db.Boats.All.Select(b => (b.Id, b.Version)).ToList());
    }
}
