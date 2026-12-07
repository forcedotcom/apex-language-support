// File-lifecycle e2e fixture (W-23631139): consumer of LifecycleMoveModel;
// the Explorer renames LifecycleMoveClient.cls to LifecycleMovedClient.cls.

public with sharing class LifecycleMoveClient {
    public Integer readWeight() {
        LifecycleMoveModel model = new LifecycleMoveModel();
        model.moveWeight = 5;
        return model.moveWeight;
    }
}
