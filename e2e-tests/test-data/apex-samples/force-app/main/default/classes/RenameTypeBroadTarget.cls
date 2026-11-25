// renameType e2e fixture (W-23631150): virtual class with static members and an inner type.
public virtual with sharing class RenameTypeBroadTarget {
    public static Integer CONST = 1;

    public class Nested {}

    public static RenameTypeBroadTarget getInstance() {
        return new RenameTypeBroadTarget();
    }

    public void run() {}
}
