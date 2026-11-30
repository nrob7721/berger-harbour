using BergerHarbour.Domain.Bookings;
using BergerHarbour.Domain.Shared;

namespace BergerHarbour.Domain.Tests.Bookings;

public class AddonLineTests
{
    [Fact]
    public void A_Miscellaneous_line_name_is_trimmed()
    {
        Assert.Equal("Sunday return fee", AddonLine.MiscellaneousName("  Sunday return fee ", "addonLines.0.name"));
    }

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("   ")]
    public void A_Miscellaneous_line_needs_a_name(string? name)
    {
        var e = Assert.Throws<DomainValidationException>(() => AddonLine.MiscellaneousName(name, "addonLines.2.name"));
        Assert.Equal("Required", e.Errors.ByField["addonLines.2.name"][0]);
    }

    [Fact]
    public void A_Miscellaneous_line_name_is_at_most_100_characters()
    {
        Assert.Equal(100, AddonLine.MiscellaneousName(new string('a', 100) + "  ", "addonLines.0.name").Length);
        var e = Assert.Throws<DomainValidationException>(() => AddonLine.MiscellaneousName(new string('a', 101), "addonLines.0.name"));
        Assert.Equal("At most 100 characters.", e.Errors.ByField["addonLines.0.name"][0]);
    }
}
