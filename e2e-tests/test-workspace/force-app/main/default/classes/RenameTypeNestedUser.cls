// renameType e2e fixture (W-25227671): an Outer.Inner use of the inner class from another file.
public with sharing class RenameTypeNestedUser {
    RenameTypeNestedDemo.RenameTypeNestedInner made = new RenameTypeNestedDemo.RenameTypeNestedInner();
}
