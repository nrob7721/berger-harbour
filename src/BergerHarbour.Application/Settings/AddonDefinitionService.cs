using BergerHarbour.Application.Settings.Dtos;
using BergerHarbour.Domain.Settings;
using BergerHarbour.Domain.Shared;

namespace BergerHarbour.Application.Settings;

/// <summary>The add-on catalogue (<c>AddonDefinitionsController</c>). Delete deactivates; order changes only through reordering.</summary>
public sealed class AddonDefinitionService
{
    private readonly IAddonDefinitionRepository addons;

    public AddonDefinitionService(IAddonDefinitionRepository addons)
    {
        this.addons = addons;
    }

    public async Task<IReadOnlyList<AddonDto>> ListAsync(CancellationToken ct = default) =>
        (await addons.ListAsync(ct)).OrderBy(a => a.SortOrder).Select(ToDto).ToList();

    /// <summary>New add-ons go to the end, before the Miscellaneous add-on (which is always last).</summary>
    public async Task<AddonDto> CreateAsync(SaveAddonRequest r, CancellationToken ct = default)
    {
        var others = (await addons.ListAsync(ct)).Where(a => !a.IsMiscellaneous).ToList();
        var addon = AddonDefinition.Create(AddonId.New(), r.Name, r.Description, r.PriceOnRequest, Prices(r), r.QuantityApplies, r.Capacity,
            r.CapacityUnitLabel, others.Count == 0 ? 0 : others.Max(a => a.SortOrder) + 1, r.IsActive);
        await addons.SaveAsync(addon, ct);
        return ToDto(addon);
    }

    public async Task<AddonDto> UpdateAsync(string id, SaveAddonRequest r, CancellationToken ct = default)
    {
        var addon = await LoadAsync(id, ct);
        addon.EnsureVersion(r.Version);
        addon.Update(r.Name, r.Description, r.PriceOnRequest, Prices(r), r.QuantityApplies, r.Capacity, r.CapacityUnitLabel, r.IsActive);
        await addons.SaveAsync(addon, ct);
        return ToDto(addon);
    }

    /// <summary>Deactivates the add-on; it keeps its place.</summary>
    public async Task<AddonDto> DeactivateAsync(string id, CancellationToken ct = default)
    {
        var addon = await LoadAsync(id, ct);
        addon.Deactivate();
        await addons.SaveAsync(addon, ct);
        return ToDto(addon);
    }

    /// <summary>
    /// Rewrites <c>SortOrder</c> from the full ordered list of ids. The Miscellaneous add-on may be left out or sent anywhere: it
    /// always stays last.
    /// </summary>
    public async Task<IReadOnlyList<AddonDto>> ReorderAsync(AddonOrderRequest request, CancellationToken ct = default)
    {
        var all = await addons.ListAsync(ct);
        var others = all.Where(a => !a.IsMiscellaneous).ToList();
        var ids = (request.AddonIds ?? []).Where(id => id != AddonId.Miscellaneous.Value).ToList();
        if (ids.Count != others.Count || ids.Distinct().Count() != ids.Count || others.Any(a => !ids.Contains(a.Id.Value)))
        {
            throw new DomainValidationException("addonIds", "Send every add-on exactly once.");
        }

        var ordered = ids.Select((id, index) =>
        {
            var addon = others.Single(a => a.Id.Value == id);
            addon.MoveTo(index);
            return addon;
        }).ToList();
        await addons.SaveAllAsync(ordered, ct);
        return ordered.Concat(all.Where(a => a.IsMiscellaneous)).Select(ToDto).ToList();
    }

    private static AddonPrices Prices(SaveAddonRequest r) => new(r.MidweekPrice, r.WeekendPrice, r.WeekPrice);

    private static AddonDto ToDto(AddonDefinition a) =>
        new(a.Id.Value, a.Name, a.Description, a.PriceOnRequest, a.Prices.Midweek, a.Prices.Weekend, a.Prices.Week, a.QuantityApplies, a.Capacity,
            a.CapacityUnitLabel, a.IsActive, a.IsMiscellaneous, a.Version);

    private async Task<AddonDefinition> LoadAsync(string id, CancellationToken ct) =>
        await addons.GetAsync(new AddonId(id), ct) ?? throw new NotFoundException("We couldn't find that add-on.");
}
