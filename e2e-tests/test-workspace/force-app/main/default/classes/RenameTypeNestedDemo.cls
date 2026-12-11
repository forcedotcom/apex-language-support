// renameType e2e fixture (W-25227671): an inner class used by a sibling inner class; the sibling's plain property is spelled like the inner class (case-insensitively).
public with sharing class RenameTypeNestedDemo {
    public class RenameTypeNestedInner {
        public RenameTypeNestedInner() {}
    }
    public class RenameTypeNestedSibling {
        public RenameTypeNestedInner renameTypeNestedInner { get; set; }
        public List<RenameTypeNestedInner> items { get; set; }
        public Map<RenameTypeNestedInner, String> byKey { get; set; }
        public Map<String, RenameTypeNestedInner> byName { get; set; }
        public RenameTypeNestedSibling() {
            RenameTypeNestedInner local = new RenameTypeNestedInner();
            this.renameTypeNestedInner = local;
        }
    }
}
