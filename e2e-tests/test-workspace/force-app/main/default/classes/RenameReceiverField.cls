// renameField e2e fixture (W-25371142): a field used as the RECEIVER of
// read-form member accesses (`item.label`). The member after the dot is not a usage.
public with sharing class RenameReceiverField {
    public class Box { public String label; }
    public Box item = new Box();

    public String read() {
        String first = item.label;
        return first + item.label;
    }
}
