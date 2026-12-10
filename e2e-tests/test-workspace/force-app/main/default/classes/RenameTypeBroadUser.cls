// renameType e2e fixture (W-23631150): qualified uses, and a same-named local in its own method.
public with sharing class RenameTypeBroadUser {
    public void statics() {
        RenameTypeBroadTarget made = RenameTypeBroadTarget.getInstance();
        Integer k = RenameTypeBroadTarget.CONST;
        RenameTypeBroadTarget.Nested i = new RenameTypeBroadTarget.Nested();
    }

    public void sameNamedLocal() {
        RenameTypeBroadTarget renameTypeBroadTarget = new RenameTypeBroadTarget();
        renameTypeBroadTarget.run();
    }
}
