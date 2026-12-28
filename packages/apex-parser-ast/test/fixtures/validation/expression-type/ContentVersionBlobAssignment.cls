public with sharing class ContentVersionBlobAssignment {
    public static void createFile(String base64data, String filename) {
        ContentVersion contentVersion = new ContentVersion();
        contentVersion.VersionData = EncodingUtil.base64Decode(base64data);
        contentVersion.Title = filename;
        contentVersion.PathOnClient = filename;
    }
}
