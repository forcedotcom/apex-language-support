// File-lifecycle e2e fixture (W-23631139): consumer of LifecycleDiscardModel;
// the client is edited and closed without saving.

public with sharing class LifecycleDiscardClient {
    public Integer readWeight() {
        LifecycleDiscardModel model = new LifecycleDiscardModel();
        model.discardWeight = 5;
        return model.discardWeight;
    }
}
