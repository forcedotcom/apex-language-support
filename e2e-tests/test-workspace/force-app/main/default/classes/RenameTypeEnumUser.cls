// renameType e2e fixture (W-23631150): enum as parameter type and qualifier.
public with sharing class RenameTypeEnumUser {
    public Boolean isRed(RenameTypeEnumHue h) {
        return h == RenameTypeEnumHue.RED;
    }
}
