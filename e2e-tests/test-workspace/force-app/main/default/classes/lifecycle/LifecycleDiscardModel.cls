// File-lifecycle e2e fixture (W-23631139): declares the field renamed after
// the client is edited and closed without saving.

public with sharing class LifecycleDiscardModel {
    public Integer discardWeight = 0;
}
