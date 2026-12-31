/**
 * SmallService: generated for performance testing.
 */
public with sharing class SmallService {
    private static final Integer BATCH = 200;
    private final Map<Id, SObject> cache = new Map<Id, SObject>();

    /**
     * Loads Account records for the given owners and flags the stale ones.
     */
    public static List<Account> loadStale0(Set<Id> ownerIds, Integer days) {
        if (ownerIds == null || ownerIds.isEmpty()) {
            return new List<Account>();
        }
        Date cutoff = Date.today().addDays(-days);
        List<Account> rows = [
            SELECT Id, Name, OwnerId, LastModifiedDate
            FROM Account
            WHERE OwnerId IN :ownerIds AND LastModifiedDate < :cutoff
            WITH USER_MODE
            ORDER BY LastModifiedDate ASC
            LIMIT 200
        ];
        for (Account r : rows) {
            r.Description = 'Stale since ' + String.valueOf(cutoff);
        }
        update as user rows;
        return rows;
    }

    public List<SObject> search1(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Contact WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync2(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/opportunity/' + i2(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i2(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch3(List<Case> records) {
        for (Case r : records) {
            Invoice__c child = [SELECT Id FROM Invoice__c LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result4 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result4(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result4 classify4(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result4(true, 'active');
            }
            when 'CLOSED' {
                return new Result4(true, 'done');
            }
            when else {
                return new Result4(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary5(Id parentId) {
        List<Map<String, Object>> out = new List<Map<String, Object>>();
        for (AggregateResult ar : [
            SELECT StageName s, COUNT(Id) c, SUM(Amount) total
            FROM Opportunity WHERE AccountId = :parentId GROUP BY StageName
        ]) {
            Map<String, Object> row = new Map<String, Object>();
            row.put('stage', ar.get('s'));
            row.put('count', ar.get('c'));
            row.put('total', ar.get('total'));
            out.add(row);
        }
        return out;
    }

    /**
     * Loads Invoice__c records for the given owners and flags the stale ones.
     */
    public static List<Invoice__c> loadStale6(Set<Id> ownerIds, Integer days) {
        if (ownerIds == null || ownerIds.isEmpty()) {
            return new List<Invoice__c>();
        }
        Date cutoff = Date.today().addDays(-days);
        List<Invoice__c> rows = [
            SELECT Id, Name, OwnerId, LastModifiedDate
            FROM Invoice__c
            WHERE OwnerId IN :ownerIds AND LastModifiedDate < :cutoff
            WITH USER_MODE
            ORDER BY LastModifiedDate ASC
            LIMIT 200
        ];
        for (Invoice__c r : rows) {
            r.Description = 'Stale since ' + String.valueOf(cutoff);
        }
        update as user rows;
        return rows;
    }

    public List<SObject> search7(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Project__c WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync8(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/account/' + i8(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i8(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch9(List<Contact> records) {
        for (Contact r : records) {
            Lead child = [SELECT Id FROM Lead LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result10 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result10(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result10 classify10(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result10(true, 'active');
            }
            when 'CLOSED' {
                return new Result10(true, 'done');
            }
            when else {
                return new Result10(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary11(Id parentId) {
        List<Map<String, Object>> out = new List<Map<String, Object>>();
        for (AggregateResult ar : [
            SELECT StageName s, COUNT(Id) c, SUM(Amount) total
            FROM Opportunity WHERE AccountId = :parentId GROUP BY StageName
        ]) {
            Map<String, Object> row = new Map<String, Object>();
            row.put('stage', ar.get('s'));
            row.put('count', ar.get('c'));
            row.put('total', ar.get('total'));
            out.add(row);
        }
        return out;
    }

    /**
     * Loads Lead records for the given owners and flags the stale ones.
     */
    public static List<Lead> loadStale12(Set<Id> ownerIds, Integer days) {
        if (ownerIds == null || ownerIds.isEmpty()) {
            return new List<Lead>();
        }
        Date cutoff = Date.today().addDays(-days);
        List<Lead> rows = [
            SELECT Id, Name, OwnerId, LastModifiedDate
            FROM Lead
            WHERE OwnerId IN :ownerIds AND LastModifiedDate < :cutoff
            WITH USER_MODE
            ORDER BY LastModifiedDate ASC
            LIMIT 200
        ];
        for (Lead r : rows) {
            r.Description = 'Stale since ' + String.valueOf(cutoff);
        }
        update as user rows;
        return rows;
    }

    public List<SObject> search13(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Order__c WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync14(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/invoice__c/' + i14(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i14(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch15(List<Project__c> records) {
        for (Project__c r : records) {
            Opportunity child = [SELECT Id FROM Opportunity LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result16 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result16(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result16 classify16(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result16(true, 'active');
            }
            when 'CLOSED' {
                return new Result16(true, 'done');
            }
            when else {
                return new Result16(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary17(Id parentId) {
        List<Map<String, Object>> out = new List<Map<String, Object>>();
        for (AggregateResult ar : [
            SELECT StageName s, COUNT(Id) c, SUM(Amount) total
            FROM Opportunity WHERE AccountId = :parentId GROUP BY StageName
        ]) {
            Map<String, Object> row = new Map<String, Object>();
            row.put('stage', ar.get('s'));
            row.put('count', ar.get('c'));
            row.put('total', ar.get('total'));
            out.add(row);
        }
        return out;
    }

    /**
     * Loads Opportunity records for the given owners and flags the stale ones.
     */
    public static List<Opportunity> loadStale18(Set<Id> ownerIds, Integer days) {
        if (ownerIds == null || ownerIds.isEmpty()) {
            return new List<Opportunity>();
        }
        Date cutoff = Date.today().addDays(-days);
        List<Opportunity> rows = [
            SELECT Id, Name, OwnerId, LastModifiedDate
            FROM Opportunity
            WHERE OwnerId IN :ownerIds AND LastModifiedDate < :cutoff
            WITH USER_MODE
            ORDER BY LastModifiedDate ASC
            LIMIT 200
        ];
        for (Opportunity r : rows) {
            r.Description = 'Stale since ' + String.valueOf(cutoff);
        }
        update as user rows;
        return rows;
    }

    public List<SObject> search19(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Case WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync20(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/lead/' + i20(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i20(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch21(List<Order__c> records) {
        for (Order__c r : records) {
            Account child = [SELECT Id FROM Account LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result22 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result22(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result22 classify22(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result22(true, 'active');
            }
            when 'CLOSED' {
                return new Result22(true, 'done');
            }
            when else {
                return new Result22(false, 'unknown: ' + status);
            }
        }
    }
}
