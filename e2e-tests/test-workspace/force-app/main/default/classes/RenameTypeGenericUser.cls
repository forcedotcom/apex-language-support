// renameType e2e fixture (W-25370411): Outer.Inner used only inside generic type arguments.
public with sharing class RenameTypeGenericUser {
    List<RenameTypeGenericSvc.RenameTypeGenericPoint> points = RenameTypeGenericSvc.locate();
    Map<String, RenameTypeGenericSvc.RenameTypeGenericPoint> byName = new Map<String, RenameTypeGenericSvc.RenameTypeGenericPoint>();
}
