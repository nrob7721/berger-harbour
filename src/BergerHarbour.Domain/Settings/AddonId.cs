namespace BergerHarbour.Domain.Settings;

/// <summary>Typed id of an add-on definition.</summary>
public readonly record struct AddonId(string Value)
{
    /// <summary>The built-in Miscellaneous add-on staff use for charges no other add-on covers (decision 45).</summary>
    public static readonly AddonId Miscellaneous = new("miscellaneous");

    public bool IsMiscellaneous => this == Miscellaneous;

    public static AddonId New() => new(Guid.NewGuid().ToString("N"));

    public override string ToString() => Value;
}
