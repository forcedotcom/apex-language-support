// renameField e2e fixture (W-25371142): STREET is declared in a class that cannot
// be extended, so `address.street` (another type's field) can never be it.
public with sharing class RenameStreetOwner {
    private static final String STREET = '1 Main St';

    public RenameStreetAddress build() {
        RenameStreetAddress address = new RenameStreetAddress();
        address.street = STREET;
        return address;
    }
}
