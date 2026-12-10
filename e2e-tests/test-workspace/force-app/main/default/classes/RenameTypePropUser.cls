// renameType e2e fixture (W-19688623): property type shapes; only the plain property renameTypePropTarget is spelled like the type (case-insensitively).
public with sharing class RenameTypePropUser {
    public RenameTypePropTarget renameTypePropTarget { get; set; }
    public List<RenameTypePropTarget> targets { get; set; }
    public Map<RenameTypePropTarget, String> byTarget { get; set; }
    public Map<String, RenameTypePropTarget> byName { get; set; }
    public RenameTypePropUser() {
        this.renameTypePropTarget = new RenameTypePropTarget();
    }
}
