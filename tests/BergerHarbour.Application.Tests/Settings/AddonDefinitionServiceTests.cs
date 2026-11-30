using BergerHarbour.Application.Settings;
using BergerHarbour.Application.Settings.Dtos;
using BergerHarbour.Application.Tests.Support;
using BergerHarbour.Domain.Settings;
using BergerHarbour.Domain.Shared;

namespace BergerHarbour.Application.Tests.Settings;

public class AddonDefinitionServiceTests
{
    private readonly ApplicationHarness h = new();

    private AddonDefinitionService Service => h.Get<AddonDefinitionService>();

    private static SaveAddonRequest Request(string name, int version = 0) => new(name, null, true, null, null, null, false, null, null, true, version);

    [Fact]
    public async Task The_Miscellaneous_addon_is_listed_last_and_flagged()
    {
        var list = await Service.ListAsync();
        Assert.Equal("miscellaneous", list[^1].Id);
        Assert.True(list[^1].IsMiscellaneous);
        Assert.All(list.SkipLast(1), a => Assert.False(a.IsMiscellaneous));
    }

    [Fact]
    public async Task The_Miscellaneous_addon_cant_be_updated_or_deleted()
    {
        var misc = h.Addon("miscellaneous");
        await Assert.ThrowsAsync<BusinessRuleException>(() => Service.UpdateAsync("miscellaneous", Request("Other", misc.Version)));
        await Assert.ThrowsAsync<BusinessRuleException>(() => Service.DeactivateAsync("miscellaneous"));
        Assert.Equal("Miscellaneous", h.Addon("miscellaneous").Name);
        Assert.True(h.Addon("miscellaneous").IsActive);
    }

    [Fact]
    public async Task A_new_addon_goes_to_the_end_before_the_Miscellaneous_addon()
    {
        var created = await Service.CreateAsync(Request("Kayak"));
        var list = await Service.ListAsync();
        Assert.Equal([created.Id, "miscellaneous"], list.TakeLast(2).Select(a => a.Id));
    }

    [Fact]
    public async Task Reordering_keeps_the_Miscellaneous_addon_last_whether_or_not_it_is_sent()
    {
        var others = (await Service.ListAsync()).Where(a => !a.IsMiscellaneous).Select(a => a.Id).ToList();
        var reversed = others.AsEnumerable().Reverse().ToList();
        var withoutIt = await Service.ReorderAsync(new AddonOrderRequest(reversed));
        Assert.Equal([.. reversed, "miscellaneous"], withoutIt.Select(a => a.Id));

        var withItFirst = await Service.ReorderAsync(new AddonOrderRequest(["miscellaneous", .. others]));
        Assert.Equal([.. others, "miscellaneous"], withItFirst.Select(a => a.Id));
        Assert.Equal([.. others, "miscellaneous"], (await Service.ListAsync()).Select(a => a.Id));
        Assert.Equal(int.MaxValue, h.Addon("miscellaneous").SortOrder);
    }

    [Fact]
    public async Task Reordering_still_needs_every_other_addon()
    {
        var others = (await Service.ListAsync()).Where(a => !a.IsMiscellaneous).Select(a => a.Id).ToList();
        var e = await Assert.ThrowsAsync<DomainValidationException>(() => Service.ReorderAsync(new AddonOrderRequest(others.Skip(1).ToList())));
        Assert.True(e.Errors.Has("addonIds"));
    }
}
