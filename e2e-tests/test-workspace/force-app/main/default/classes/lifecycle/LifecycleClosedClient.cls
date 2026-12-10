// File-lifecycle e2e fixture (W-23631139): consumer of LifecycleClosedModel;
// every editor is closed before the rename.

public with sharing class LifecycleClosedClient {
    public Integer readWeight() {
        LifecycleClosedModel model = new LifecycleClosedModel();
        model.closedWeight = 5;
        return model.closedWeight;
    }
}
