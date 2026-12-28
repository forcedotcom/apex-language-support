// renameType e2e fixture (W-25370411): an inner class declared here and used only as a qualified generic argument elsewhere.
public with sharing class RenameTypeGenericSvc {
    public class RenameTypeGenericPoint {
        public RenameTypeGenericPoint() {}
    }
    public static List<RenameTypeGenericPoint> locate() {
        return new List<RenameTypeGenericPoint>();
    }
}
