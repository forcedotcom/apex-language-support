// renameLocal e2e fixture (W-25371142): a parameter used as the RECEIVER of
// read-form member accesses (`item.label`). The member after the dot is not a usage.
public with sharing class RenameReceiverLocal {
    public class Box { public String label; }

    public String describe(Box item) {
        String first = item.label;
        String second = item.label + '!';
        return first + second;
    }
}
