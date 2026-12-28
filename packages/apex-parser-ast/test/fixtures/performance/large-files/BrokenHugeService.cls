/**
 * BrokenHugeService: generated for performance testing.
 */
public with sharing class BrokenHugeService {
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

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary23(Id parentId) {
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
     * Loads Account records for the given owners and flags the stale ones.
     */
    public static List<Account> loadStale24(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search25(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Contact WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync26(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/opportunity/' + i26(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i26(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch27(List<Case> records) {
        for (Case r : records) {
            Invoice__c child = [SELECT Id FROM Invoice__c LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result28 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result28(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result28 classify28(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result28(true, 'active');
            }
            when 'CLOSED' {
                return new Result28(true, 'done');
            }
            when else {
                return new Result28(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary29(Id parentId) {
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
    public static List<Invoice__c> loadStale30(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search31(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Project__c WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync32(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/account/' + i32(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i32(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch33(List<Contact> records) {
        for (Contact r : records) {
            Lead child = [SELECT Id FROM Lead LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result34 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result34(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result34 classify34(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result34(true, 'active');
            }
            when 'CLOSED' {
                return new Result34(true, 'done');
            }
            when else {
                return new Result34(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary35(Id parentId) {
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
    public static List<Lead> loadStale36(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search37(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Order__c WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync38(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/invoice__c/' + i38(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i38(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch39(List<Project__c> records) {
        for (Project__c r : records) {
            Opportunity child = [SELECT Id FROM Opportunity LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result40 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result40(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result40 classify40(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result40(true, 'active');
            }
            when 'CLOSED' {
                return new Result40(true, 'done');
            }
            when else {
                return new Result40(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary41(Id parentId) {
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
    public static List<Opportunity> loadStale42(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search43(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Case WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync44(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/lead/' + i44(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i44(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch45(List<Order__c> records) {
        for (Order__c r : records) {
            Account child = [SELECT Id FROM Account LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result46 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result46(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result46 classify46(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result46(true, 'active');
            }
            when 'CLOSED' {
                return new Result46(true, 'done');
            }
            when else {
                return new Result46(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary47(Id parentId) {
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
     * Loads Account records for the given owners and flags the stale ones.
     */
    public static List<Account> loadStale48(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search49(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Contact WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync50(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/opportunity/' + i50(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i50(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch51(List<Case> records) {
        for (Case r : records) {
            Invoice__c child = [SELECT Id FROM Invoice__c LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result52 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result52(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result52 classify52(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result52(true, 'active');
            }
            when 'CLOSED' {
                return new Result52(true, 'done');
            }
            when else {
                return new Result52(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary53(Id parentId) {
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
    public static List<Invoice__c> loadStale54(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search55(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Project__c WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync56(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/account/' + i56(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i56(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch57(List<Contact> records) {
        for (Contact r : records) {
            Lead child = [SELECT Id FROM Lead LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result58 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result58(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result58 classify58(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result58(true, 'active');
            }
            when 'CLOSED' {
                return new Result58(true, 'done');
            }
            when else {
                return new Result58(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary59(Id parentId) {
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
    public static List<Lead> loadStale60(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search61(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Order__c WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync62(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/invoice__c/' + i62(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i62(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch63(List<Project__c> records) {
        for (Project__c r : records) {
            Opportunity child = [SELECT Id FROM Opportunity LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result64 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result64(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result64 classify64(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result64(true, 'active');
            }
            when 'CLOSED' {
                return new Result64(true, 'done');
            }
            when else {
                return new Result64(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary65(Id parentId) {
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
    public static List<Opportunity> loadStale66(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search67(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Case WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync68(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/lead/' + i68(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i68(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch69(List<Order__c> records) {
        for (Order__c r : records) {
            Account child = [SELECT Id FROM Account LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result70 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result70(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result70 classify70(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result70(true, 'active');
            }
            when 'CLOSED' {
                return new Result70(true, 'done');
            }
            when else {
                return new Result70(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary71(Id parentId) {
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
     * Loads Account records for the given owners and flags the stale ones.
     */
    public static List<Account> loadStale72(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search73(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Contact WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync74(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/opportunity/' + i74(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i74(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch75(List<Case> records) {
        for (Case r : records) {
            Invoice__c child = [SELECT Id FROM Invoice__c LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result76 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result76(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result76 classify76(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result76(true, 'active');
            }
            when 'CLOSED' {
                return new Result76(true, 'done');
            }
            when else {
                return new Result76(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary77(Id parentId) {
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
    public static List<Invoice__c> loadStale78(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search79(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Project__c WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync80(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/account/' + i80(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i80(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch81(List<Contact> records) {
        for (Contact r : records) {
            Lead child = [SELECT Id FROM Lead LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result82 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result82(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result82 classify82(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result82(true, 'active');
            }
            when 'CLOSED' {
                return new Result82(true, 'done');
            }
            when else {
                return new Result82(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary83(Id parentId) {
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
    public static List<Lead> loadStale84(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search85(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Order__c WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync86(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/invoice__c/' + i86(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i86(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch87(List<Project__c> records) {
        for (Project__c r : records) {
            Opportunity child = [SELECT Id FROM Opportunity LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result88 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result88(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result88 classify88(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result88(true, 'active');
            }
            when 'CLOSED' {
                return new Result88(true, 'done');
            }
            when else {
                return new Result88(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary89(Id parentId) {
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
    public static List<Opportunity> loadStale90(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search91(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Case WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync92(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/lead/' + i92(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i92(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch93(List<Order__c> records) {
        for (Order__c r : records) {
            Account child = [SELECT Id FROM Account LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result94 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result94(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result94 classify94(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result94(true, 'active');
            }
            when 'CLOSED' {
                return new Result94(true, 'done');
            }
            when else {
                return new Result94(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary95(Id parentId) {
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
     * Loads Account records for the given owners and flags the stale ones.
     */
    public static List<Account> loadStale96(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search97(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Contact WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync98(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/opportunity/' + i98(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i98(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch99(List<Case> records) {
        for (Case r : records) {
            Invoice__c child = [SELECT Id FROM Invoice__c LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result100 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result100(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result100 classify100(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result100(true, 'active');
            }
            when 'CLOSED' {
                return new Result100(true, 'done');
            }
            when else {
                return new Result100(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary101(Id parentId) {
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
    public static List<Invoice__c> loadStale102(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search103(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Project__c WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync104(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/account/' + i104(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i104(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch105(List<Contact> records) {
        for (Contact r : records) {
            Lead child = [SELECT Id FROM Lead LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result106 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result106(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result106 classify106(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result106(true, 'active');
            }
            when 'CLOSED' {
                return new Result106(true, 'done');
            }
            when else {
                return new Result106(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary107(Id parentId) {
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
    public static List<Lead> loadStale108(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search109(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Order__c WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync110(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/invoice__c/' + i110(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i110(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch111(List<Project__c> records) {
        for (Project__c r : records) {
            Opportunity child = [SELECT Id FROM Opportunity LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result112 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result112(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result112 classify112(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result112(true, 'active');
            }
            when 'CLOSED' {
                return new Result112(true, 'done');
            }
            when else {
                return new Result112(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary113(Id parentId) {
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
    public static List<Opportunity> loadStale114(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search115(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Case WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync116(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/lead/' + i116(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i116(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch117(List<Order__c> records) {
        for (Order__c r : records) {
            Account child = [SELECT Id FROM Account LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result118 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result118(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result118 classify118(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result118(true, 'active');
            }
            when 'CLOSED' {
                return new Result118(true, 'done');
            }
            when else {
                return new Result118(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary119(Id parentId) {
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
     * Loads Account records for the given owners and flags the stale ones.
     */
    public static List<Account> loadStale120(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search121(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Contact WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync122(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/opportunity/' + i122(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i122(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch123(List<Case> records) {
        for (Case r : records) {
            Invoice__c child = [SELECT Id FROM Invoice__c LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result124 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result124(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result124 classify124(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result124(true, 'active');
            }
            when 'CLOSED' {
                return new Result124(true, 'done');
            }
            when else {
                return new Result124(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary125(Id parentId) {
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
    public static List<Invoice__c> loadStale126(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search127(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Project__c WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync128(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/account/' + i128(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i128(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch129(List<Contact> records) {
        for (Contact r : records) {
            Lead child = [SELECT Id FROM Lead LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result130 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result130(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result130 classify130(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result130(true, 'active');
            }
            when 'CLOSED' {
                return new Result130(true, 'done');
            }
            when else {
                return new Result130(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary131(Id parentId) {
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
    public static List<Lead> loadStale132(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search133(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Order__c WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync134(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/invoice__c/' + i134(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i134(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch135(List<Project__c> records) {
        for (Project__c r : records) {
            Opportunity child = [SELECT Id FROM Opportunity LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result136 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result136(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result136 classify136(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result136(true, 'active');
            }
            when 'CLOSED' {
                return new Result136(true, 'done');
            }
            when else {
                return new Result136(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary137(Id parentId) {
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
    public static List<Opportunity> loadStale138(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search139(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Case WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync140(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/lead/' + i140(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i140(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch141(List<Order__c> records) {
        for (Order__c r : records) {
            Account child = [SELECT Id FROM Account LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result142 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result142(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result142 classify142(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result142(true, 'active');
            }
            when 'CLOSED' {
                return new Result142(true, 'done');
            }
            when else {
                return new Result142(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary143(Id parentId) {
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
     * Loads Account records for the given owners and flags the stale ones.
     */
    public static List<Account> loadStale144(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search145(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Contact WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync146(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/opportunity/' + i146(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i146(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch147(List<Case> records) {
        for (Case r : records) {
            Invoice__c child = [SELECT Id FROM Invoice__c LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result148 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result148(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result148 classify148(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result148(true, 'active');
            }
            when 'CLOSED' {
                return new Result148(true, 'done');
            }
            when else {
                return new Result148(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary149(Id parentId) {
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
    public static List<Invoice__c> loadStale150(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search151(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Project__c WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync152(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/account/' + i152(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i152(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch153(List<Contact> records) {
        for (Contact r : records) {
            Lead child = [SELECT Id FROM Lead LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result154 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result154(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result154 classify154(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result154(true, 'active');
            }
            when 'CLOSED' {
                return new Result154(true, 'done');
            }
            when else {
                return new Result154(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary155(Id parentId) {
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
    public static List<Lead> loadStale156(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search157(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Order__c WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync158(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/invoice__c/' + i158(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i158(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch159(List<Project__c> records) {
        for (Project__c r : records) {
            Opportunity child = [SELECT Id FROM Opportunity LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result160 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result160(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result160 classify160(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result160(true, 'active');
            }
            when 'CLOSED' {
                return new Result160(true, 'done');
            }
            when else {
                return new Result160(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary161(Id parentId) {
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
    public static List<Opportunity> loadStale162(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search163(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Case WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync164(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/lead/' + i164(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i164(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch165(List<Order__c> records) {
        for (Order__c r : records) {
            Account child = [SELECT Id FROM Account LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result166 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result166(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result166 classify166(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result166(true, 'active');
            }
            when 'CLOSED' {
                return new Result166(true, 'done');
            }
            when else {
                return new Result166(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary167(Id parentId) {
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
     * Loads Account records for the given owners and flags the stale ones.
     */
    public static List<Account> loadStale168(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search169(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Contact WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync170(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/opportunity/' + i170(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i170(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch171(List<Case> records) {
        for (Case r : records) {
            Invoice__c child = [SELECT Id FROM Invoice__c LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result172 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result172(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result172 classify172(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result172(true, 'active');
            }
            when 'CLOSED' {
                return new Result172(true, 'done');
            }
            when else {
                return new Result172(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary173(Id parentId) {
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
    public static List<Invoice__c> loadStale174(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search175(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Project__c WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync176(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/account/' + i176(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i176(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch177(List<Contact> records) {
        for (Contact r : records) {
            Lead child = [SELECT Id FROM Lead LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result178 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result178(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result178 classify178(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result178(true, 'active');
            }
            when 'CLOSED' {
                return new Result178(true, 'done');
            }
            when else {
                return new Result178(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary179(Id parentId) {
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
    public static List<Lead> loadStale180(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search181(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Order__c WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync182(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/invoice__c/' + i182(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i182(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch183(List<Project__c> records) {
        for (Project__c r : records) {
            Opportunity child = [SELECT Id FROM Opportunity LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result184 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result184(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result184 classify184(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result184(true, 'active');
            }
            when 'CLOSED' {
                return new Result184(true, 'done');
            }
            when else {
                return new Result184(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary185(Id parentId) {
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
    public static List<Opportunity> loadStale186(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search187(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Case WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync188(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/lead/' + i188(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i188(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch189(List<Order__c> records) {
        for (Order__c r : records) {
            Account child = [SELECT Id FROM Account LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result190 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result190(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result190 classify190(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result190(true, 'active');
            }
            when 'CLOSED' {
                return new Result190(true, 'done');
            }
            when else {
                return new Result190(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary191(Id parentId) {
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
     * Loads Account records for the given owners and flags the stale ones.
     */
    public static List<Account> loadStale192(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search193(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Contact WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync194(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/opportunity/' + i194(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i194(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch195(List<Case> records) {
        for (Case r : records) {
            Invoice__c child = [SELECT Id FROM Invoice__c LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result196 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result196(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result196 classify196(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result196(true, 'active');
            }
            when 'CLOSED' {
                return new Result196(true, 'done');
            }
            when else {
                return new Result196(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary197(Id parentId) {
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
    public static List<Invoice__c> loadStale198(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search199(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Project__c WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync200(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/account/' + i200(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i200(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch201(List<Contact> records) {
        for (Contact r : records) {
            Lead child = [SELECT Id FROM Lead LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result202 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result202(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result202 classify202(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result202(true, 'active');
            }
            when 'CLOSED' {
                return new Result202(true, 'done');
            }
            when else {
                return new Result202(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary203(Id parentId) {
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
    public static List<Lead> loadStale204(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search205(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Order__c WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync206(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/invoice__c/' + i206(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i206(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch207(List<Project__c> records) {
        for (Project__c r : records) {
            Opportunity child = [SELECT Id FROM Opportunity LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result208 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result208(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result208 classify208(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result208(true, 'active');
            }
            when 'CLOSED' {
                return new Result208(true, 'done');
            }
            when else {
                return new Result208(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary209(Id parentId) {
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
    public static List<Opportunity> loadStale210(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search211(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Case WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync212(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/lead/' + i212(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i212(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch213(List<Order__c> records) {
        for (Order__c r : records) {
            Account child = [SELECT Id FROM Account LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result214 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result214(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result214 classify214(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result214(true, 'active');
            }
            when 'CLOSED' {
                return new Result214(true, 'done');
            }
            when else {
                return new Result214(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary215(Id parentId) {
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
     * Loads Account records for the given owners and flags the stale ones.
     */
    public static List<Account> loadStale216(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search217(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Contact WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync218(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/opportunity/' + i218(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i218(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch219(List<Case> records) {
        for (Case r : records) {
            Invoice__c child = [SELECT Id FROM Invoice__c LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result220 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result220(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result220 classify220(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result220(true, 'active');
            }
            when 'CLOSED' {
                return new Result220(true, 'done');
            }
            when else {
                return new Result220(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary221(Id parentId) {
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
    public static List<Invoice__c> loadStale222(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search223(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Project__c WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync224(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/account/' + i224(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i224(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch225(List<Contact> records) {
        for (Contact r : records) {
            Lead child = [SELECT Id FROM Lead LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result226 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result226(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result226 classify226(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result226(true, 'active');
            }
            when 'CLOSED' {
                return new Result226(true, 'done');
            }
            when else {
                return new Result226(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary227(Id parentId) {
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
    public static List<Lead> loadStale228(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search229(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Order__c WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync230(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/invoice__c/' + i230(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i230(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch231(List<Project__c> records) {
        for (Project__c r : records) {
            Opportunity child = [SELECT Id FROM Opportunity LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result232 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result232(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result232 classify232(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result232(true, 'active');
            }
            when 'CLOSED' {
                return new Result232(true, 'done');
            }
            when else {
                return new Result232(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary233(Id parentId) {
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
    public static List<Opportunity> loadStale234(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search235(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Case WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync236(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/lead/' + i236(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i236(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch237(List<Order__c> records) {
        for (Order__c r : records) {
            Account child = [SELECT Id FROM Account LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result238 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result238(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result238 classify238(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result238(true, 'active');
            }
            when 'CLOSED' {
                return new Result238(true, 'done');
            }
            when else {
                return new Result238(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary239(Id parentId) {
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
     * Loads Account records for the given owners and flags the stale ones.
     */
    public static List<Account> loadStale240(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search241(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Contact WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync242(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/opportunity/' + i242(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i242(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch243(List<Case> records) {
        for (Case r : records) {
            Invoice__c child = [SELECT Id FROM Invoice__c LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result244 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result244(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result244 classify244(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result244(true, 'active');
            }
            when 'CLOSED' {
                return new Result244(true, 'done');
            }
            when else {
                return new Result244(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary245(Id parentId) {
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
    public static List<Invoice__c> loadStale246(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search247(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Project__c WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync248(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/account/' + i248(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i248(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch249(List<Contact> records) {
        for (Contact r : records) {
            Lead child = [SELECT Id FROM Lead LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result250 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result250(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result250 classify250(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result250(true, 'active');
            }
            when 'CLOSED' {
                return new Result250(true, 'done');
            }
            when else {
                return new Result250(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary251(Id parentId) {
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
    public static List<Lead> loadStale252(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search253(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Order__c WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync254(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/invoice__c/' + i254(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i254(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch255(List<Project__c> records) {
        for (Project__c r : records) {
            Opportunity child = [SELECT Id FROM Opportunity LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result256 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result256(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result256 classify256(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result256(true, 'active');
            }
            when 'CLOSED' {
                return new Result256(true, 'done');
            }
            when else {
                return new Result256(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary257(Id parentId) {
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
    public static List<Opportunity> loadStale258(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search259(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Case WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync260(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/lead/' + i260(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i260(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch261(List<Order__c> records) {
        for (Order__c r : records) {
            Account child = [SELECT Id FROM Account LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result262 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result262(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result262 classify262(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result262(true, 'active');
            }
            when 'CLOSED' {
                return new Result262(true, 'done');
            }
            when else {
                return new Result262(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary263(Id parentId) {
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
     * Loads Account records for the given owners and flags the stale ones.
     */
    public static List<Account> loadStale264(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search265(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Contact WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync266(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/opportunity/' + i266(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i266(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch267(List<Case> records) {
        for (Case r : records) {
            Invoice__c child = [SELECT Id FROM Invoice__c LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result268 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result268(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result268 classify268(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result268(true, 'active');
            }
            when 'CLOSED' {
                return new Result268(true, 'done');
            }
            when else {
                return new Result268(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary269(Id parentId) {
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
    public static List<Invoice__c> loadStale270(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search271(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Project__c WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync272(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/account/' + i272(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i272(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch273(List<Contact> records) {
        for (Contact r : records) {
            Lead child = [SELECT Id FROM Lead LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result274 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result274(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result274 classify274(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result274(true, 'active');
            }
            when 'CLOSED' {
                return new Result274(true, 'done');
            }
            when else {
                return new Result274(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary275(Id parentId) {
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
    public static List<Lead> loadStale276(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search277(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Order__c WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync278(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/invoice__c/' + i278(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i278(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch279(List<Project__c> records) {
        for (Project__c r : records) {
            Opportunity child = [SELECT Id FROM Opportunity LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result280 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result280(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result280 classify280(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result280(true, 'active');
            }
            when 'CLOSED' {
                return new Result280(true, 'done');
            }
            when else {
                return new Result280(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary281(Id parentId) {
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
    public static List<Opportunity> loadStale282(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search283(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Case WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync284(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/lead/' + i284(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i284(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch285(List<Order__c> records) {
        for (Order__c r : records) {
            Account child = [SELECT Id FROM Account LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result286 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result286(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result286 classify286(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result286(true, 'active');
            }
            when 'CLOSED' {
                return new Result286(true, 'done');
            }
            when else {
                return new Result286(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary287(Id parentId) {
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
     * Loads Account records for the given owners and flags the stale ones.
     */
    public static List<Account> loadStale288(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search289(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Contact WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync290(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/opportunity/' + i290(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i290(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch291(List<Case> records) {
        for (Case r : records) {
            Invoice__c child = [SELECT Id FROM Invoice__c LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result292 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result292(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result292 classify292(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result292(true, 'active');
            }
            when 'CLOSED' {
                return new Result292(true, 'done');
            }
            when else {
                return new Result292(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary293(Id parentId) {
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
    public static List<Invoice__c> loadStale294(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search295(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Project__c WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync296(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/account/' + i296(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i296(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch297(List<Contact> records) {
        for (Contact r : records) {
            Lead child = [SELECT Id FROM Lead LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result298 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result298(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result298 classify298(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result298(true, 'active');
            }
            when 'CLOSED' {
                return new Result298(true, 'done');
            }
            when else {
                return new Result298(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary299(Id parentId) {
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
    public static List<Lead> loadStale300(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search301(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Order__c WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync302(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/invoice__c/' + i302(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i302(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch303(List<Project__c> records) {
        for (Project__c r : records) {
            Opportunity child = [SELECT Id FROM Opportunity LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result304 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result304(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result304 classify304(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result304(true, 'active');
            }
            when 'CLOSED' {
                return new Result304(true, 'done');
            }
            when else {
                return new Result304(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary305(Id parentId) {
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
    public static List<Opportunity> loadStale306(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search307(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Case WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync308(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/lead/' + i308(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i308(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch309(List<Order__c> records) {
        for (Order__c r : records) {
            Account child = [SELECT Id FROM Account LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result310 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result310(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result310 classify310(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result310(true, 'active');
            }
            when 'CLOSED' {
                return new Result310(true, 'done');
            }
            when else {
                return new Result310(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary311(Id parentId) {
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
     * Loads Account records for the given owners and flags the stale ones.
     */
    public static List<Account> loadStale312(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search313(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Contact WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync314(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/opportunity/' + i314(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i314(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch315(List<Case> records) {
        for (Case r : records) {
            Invoice__c child = [SELECT Id FROM Invoice__c LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result316 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result316(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result316 classify316(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result316(true, 'active');
            }
            when 'CLOSED' {
                return new Result316(true, 'done');
            }
            when else {
                return new Result316(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary317(Id parentId) {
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
    public static List<Invoice__c> loadStale318(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search319(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Project__c WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync320(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/account/' + i320(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i320(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch321(List<Contact> records) {
        for (Contact r : records) {
            Lead child = [SELECT Id FROM Lead LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result322 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result322(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result322 classify322(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result322(true, 'active');
            }
            when 'CLOSED' {
                return new Result322(true, 'done');
            }
            when else {
                return new Result322(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary323(Id parentId) {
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
    public static List<Lead> loadStale324(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search325(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Order__c WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync326(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/invoice__c/' + i326(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i326(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch327(List<Project__c> records) {
        for (Project__c r : records) {
            Opportunity child = [SELECT Id FROM Opportunity LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result328 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result328(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result328 classify328(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result328(true, 'active');
            }
            when 'CLOSED' {
                return new Result328(true, 'done');
            }
            when else {
                return new Result328(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary329(Id parentId) {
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
    public static List<Opportunity> loadStale330(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search331(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Case WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync332(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/lead/' + i332(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i332(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch333(List<Order__c> records) {
        for (Order__c r : records) {
            Account child = [SELECT Id FROM Account LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result334 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result334(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result334 classify334(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result334(true, 'active');
            }
            when 'CLOSED' {
                return new Result334(true, 'done');
            }
            when else {
                return new Result334(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary335(Id parentId) {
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
     * Loads Account records for the given owners and flags the stale ones.
     */
    public static List<Account> loadStale336(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search337(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Contact WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync338(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/opportunity/' + i338(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i338(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch339(List<Case> records) {
        for (Case r : records) {
            Invoice__c child = [SELECT Id FROM Invoice__c LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result340 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result340(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result340 classify340(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result340(true, 'active');
            }
            when 'CLOSED' {
                return new Result340(true, 'done');
            }
            when else {
                return new Result340(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary341(Id parentId) {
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
    public static List<Invoice__c> loadStale342(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search343(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Project__c WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync344(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/account/' + i344(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i344(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch345(List<Contact> records) {
        for (Contact r : records) {
            Lead child = [SELECT Id FROM Lead LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result346 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result346(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result346 classify346(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result346(true, 'active');
            }
            when 'CLOSED' {
                return new Result346(true, 'done');
            }
            when else {
                return new Result346(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary347(Id parentId) {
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
    public static List<Lead> loadStale348(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search349(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Order__c WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync350(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/invoice__c/' + i350(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i350(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch351(List<Project__c> records) {
        for (Project__c r : records) {
            Opportunity child = [SELECT Id FROM Opportunity LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result352 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result352(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result352 classify352(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result352(true, 'active');
            }
            when 'CLOSED' {
                return new Result352(true, 'done');
            }
            when else {
                return new Result352(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary353(Id parentId) {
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
    public static List<Opportunity> loadStale354(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search355(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Case WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync356(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/lead/' + i356(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i356(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch357(List<Order__c> records) {
        for (Order__c r : records) {
            Account child = [SELECT Id FROM Account LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result358 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result358(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result358 classify358(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result358(true, 'active');
            }
            when 'CLOSED' {
                return new Result358(true, 'done');
            }
            when else {
                return new Result358(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary359(Id parentId) {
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
     * Loads Account records for the given owners and flags the stale ones.
     */
    public static List<Account> loadStale360(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search361(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Contact WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync362(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/opportunity/' + i362(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i362(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch363(List<Case> records) {
        for (Case r : records) {
            Invoice__c child = [SELECT Id FROM Invoice__c LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result364 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result364(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result364 classify364(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result364(true, 'active');
            }
            when 'CLOSED' {
                return new Result364(true, 'done');
            }
            when else {
                return new Result364(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary365(Id parentId) {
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
    public static List<Invoice__c> loadStale366(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search367(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Project__c WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync368(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/account/' + i368(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i368(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch369(List<Contact> records) {
        for (Contact r : records) {
            Lead child = [SELECT Id FROM Lead LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result370 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result370(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result370 classify370(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result370(true, 'active');
            }
            when 'CLOSED' {
                return new Result370(true, 'done');
            }
            when else {
                return new Result370(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary371(Id parentId) {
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
    public static List<Lead> loadStale372(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search373(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Order__c WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync374(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/invoice__c/' + i374(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i374(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch375(List<Project__c> records) {
        for (Project__c r : records) {
            Opportunity child = [SELECT Id FROM Opportunity LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result376 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result376(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result376 classify376(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result376(true, 'active');
            }
            when 'CLOSED' {
                return new Result376(true, 'done');
            }
            when else {
                return new Result376(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary377(Id parentId) {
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
    public static List<Opportunity> loadStale378(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search379(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Case WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync380(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/lead/' + i380(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i380(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch381(List<Order__c> records) {
        for (Order__c r : records) {
            Account child = [SELECT Id FROM Account LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result382 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result382(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result382 classify382(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result382(true, 'active');
            }
            when 'CLOSED' {
                return new Result382(true, 'done');
            }
            when else {
                return new Result382(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary383(Id parentId) {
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
     * Loads Account records for the given owners and flags the stale ones.
     */
    public static List<Account> loadStale384(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search385(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Contact WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync386(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/opportunity/' + i386(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i386(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch387(List<Case> records) {
        for (Case r : records) {
            Invoice__c child = [SELECT Id FROM Invoice__c LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result388 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result388(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result388 classify388(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result388(true, 'active');
            }
            when 'CLOSED' {
                return new Result388(true, 'done');
            }
            when else {
                return new Result388(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary389(Id parentId) {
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
    public static List<Invoice__c> loadStale390(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search391(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Project__c WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync392(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/account/' + i392(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i392(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch393(List<Contact> records) {
        for (Contact r : records) {
            Lead child = [SELECT Id FROM Lead LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result394 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result394(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result394 classify394(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result394(true, 'active');
            }
            when 'CLOSED' {
                return new Result394(true, 'done');
            }
            when else {
                return new Result394(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary395(Id parentId) {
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
    public static List<Lead> loadStale396(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search397(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Order__c WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync398(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/invoice__c/' + i398(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i398(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch399(List<Project__c> records) {
        for (Project__c r : records) {
            Opportunity child = [SELECT Id FROM Opportunity LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result400 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result400(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result400 classify400(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result400(true, 'active');
            }
            when 'CLOSED' {
                return new Result400(true, 'done');
            }
            when else {
                return new Result400(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary401(Id parentId) {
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
    public static List<Opportunity> loadStale402(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search403(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Case WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync404(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/lead/' + i404(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i404(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch405(List<Order__c> records) {
        for (Order__c r : records) {
            Account child = [SELECT Id FROM Account LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result406 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result406(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result406 classify406(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result406(true, 'active');
            }
            when 'CLOSED' {
                return new Result406(true, 'done');
            }
            when else {
                return new Result406(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary407(Id parentId) {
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
     * Loads Account records for the given owners and flags the stale ones.
     */
    public static List<Account> loadStale408(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search409(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Contact WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync410(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/opportunity/' + i410(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i410(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch411(List<Case> records) {
        for (Case r : records) {
            Invoice__c child = [SELECT Id FROM Invoice__c LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result412 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result412(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result412 classify412(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result412(true, 'active');
            }
            when 'CLOSED' {
                return new Result412(true, 'done');
            }
            when else {
                return new Result412(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary413(Id parentId) {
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
    public static List<Invoice__c> loadStale414(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search415(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Project__c WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync416(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/account/' + i416(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i416(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch417(List<Contact> records) {
        for (Contact r : records) {
            Lead child = [SELECT Id FROM Lead LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result418 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result418(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result418 classify418(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result418(true, 'active');
            }
            when 'CLOSED' {
                return new Result418(true, 'done');
            }
            when else {
                return new Result418(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary419(Id parentId) {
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
    public static List<Lead> loadStale420(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search421(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Order__c WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync422(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/invoice__c/' + i422(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i422(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch423(List<Project__c> records) {
        for (Project__c r : records) {
            Opportunity child = [SELECT Id FROM Opportunity LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result424 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result424(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result424 classify424(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result424(true, 'active');
            }
            when 'CLOSED' {
                return new Result424(true, 'done');
            }
            when else {
                return new Result424(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary425(Id parentId) {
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
    public static List<Opportunity> loadStale426(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search427(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Case WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync428(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/lead/' + i428(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i428(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch429(List<Order__c> records) {
        for (Order__c r : records) {
            Account child = [SELECT Id FROM Account LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result430 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result430(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result430 classify430(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result430(true, 'active');
            }
            when 'CLOSED' {
                return new Result430(true, 'done');
            }
            when else {
                return new Result430(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary431(Id parentId) {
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
     * Loads Account records for the given owners and flags the stale ones.
     */
    public static List<Account> loadStale432(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search433(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Contact WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync434(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/opportunity/' + i434(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i434(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch435(List<Case> records) {
        for (Case r : records) {
            Invoice__c child = [SELECT Id FROM Invoice__c LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result436 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result436(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result436 classify436(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result436(true, 'active');
            }
            when 'CLOSED' {
                return new Result436(true, 'done');
            }
            when else {
                return new Result436(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary437(Id parentId) {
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
    public static List<Invoice__c> loadStale438(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search439(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Project__c WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync440(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/account/' + i440(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i440(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch441(List<Contact> records) {
        for (Contact r : records) {
            Lead child = [SELECT Id FROM Lead LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result442 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result442(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result442 classify442(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result442(true, 'active');
            }
            when 'CLOSED' {
                return new Result442(true, 'done');
            }
            when else {
                return new Result442(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary443(Id parentId) {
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
    public static List<Lead> loadStale444(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search445(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Order__c WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync446(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/invoice__c/' + i446(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i446(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch447(List<Project__c> records) {
        for (Project__c r : records) {
            Opportunity child = [SELECT Id FROM Opportunity LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result448 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result448(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result448 classify448(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result448(true, 'active');
            }
            when 'CLOSED' {
                return new Result448(true, 'done');
            }
            when else {
                return new Result448(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary449(Id parentId) {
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
    public static List<Opportunity> loadStale450(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search451(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Case WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync452(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/lead/' + i452(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i452(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch453(List<Order__c> records) {
        for (Order__c r : records) {
            Account child = [SELECT Id FROM Account LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result454 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result454(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result454 classify454(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result454(true, 'active');
            }
            when 'CLOSED' {
                return new Result454(true, 'done');
            }
            when else {
                return new Result454(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary455(Id parentId) {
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
     * Loads Account records for the given owners and flags the stale ones.
     */
    public static List<Account> loadStale456(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search457(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Contact WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync458(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/opportunity/' + i458(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i458(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch459(List<Case> records) {
        for (Case r : records) {
            Invoice__c child = [SELECT Id FROM Invoice__c LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result460 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result460(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result460 classify460(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result460(true, 'active');
            }
            when 'CLOSED' {
                return new Result460(true, 'done');
            }
            when else {
                return new Result460(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary461(Id parentId) {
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
    public static List<Invoice__c> loadStale462(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search463(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Project__c WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync464(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/account/' + i464(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i464(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch465(List<Contact> records) {
        for (Contact r : records) {
            Lead child = [SELECT Id FROM Lead LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result466 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result466(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result466 classify466(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result466(true, 'active');
            }
            when 'CLOSED' {
                return new Result466(true, 'done');
            }
            when else {
                return new Result466(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary467(Id parentId) {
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
    public static List<Lead> loadStale468(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search469(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Order__c WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync470(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/invoice__c/' + i470(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i470(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch471(List<Project__c> records) {
        for (Project__c r : records) {
            Opportunity child = [SELECT Id FROM Opportunity LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result472 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result472(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result472 classify472(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result472(true, 'active');
            }
            when 'CLOSED' {
                return new Result472(true, 'done');
            }
            when else {
                return new Result472(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary473(Id parentId) {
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
    public static List<Opportunity> loadStale474(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search475(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Case WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync476(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/lead/' + i476(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i476(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch477(List<Order__c> records) {
        for (Order__c r : records) {
            Account child = [SELECT Id FROM Account LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result478 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result478(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result478 classify478(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result478(true, 'active');
            }
            when 'CLOSED' {
                return new Result478(true, 'done');
            }
            when else {
                return new Result478(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary479(Id parentId) {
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
     * Loads Account records for the given owners and flags the stale ones.
     */
    public static List<Account> loadStale480(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search481(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Contact WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync482(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/opportunity/' + i482(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i482(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch483(List<Case> records) {
        for (Case r : records) {
            Invoice__c child = [SELECT Id FROM Invoice__c LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result484 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result484(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result484 classify484(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result484(true, 'active');
            }
            when 'CLOSED' {
                return new Result484(true, 'done');
            }
            when else {
                return new Result484(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary485(Id parentId) {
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
    public static List<Invoice__c> loadStale486(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search487(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Project__c WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync488(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/account/' + i488(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i488(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch489(List<Contact> records) {
        for (Contact r : records) {
            Lead child = [SELECT Id FROM Lead LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result490 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result490(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result490 classify490(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result490(true, 'active');
            }
            when 'CLOSED' {
                return new Result490(true, 'done');
            }
            when else {
                return new Result490(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary491(Id parentId) {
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
    public static List<Lead> loadStale492(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search493(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Order__c WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync494(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/invoice__c/' + i494(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i494(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch495(List<Project__c> records) {
        for (Project__c r : records) {
            Opportunity child = [SELECT Id FROM Opportunity LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result496 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result496(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result496 classify496(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result496(true, 'active');
            }
            when 'CLOSED' {
                return new Result496(true, 'done');
            }
            when else {
                return new Result496(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary497(Id parentId) {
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
    public static List<Opportunity> loadStale498(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search499(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Case WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync500(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/lead/' + i500(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i500(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch501(List<Order__c> records) {
        for (Order__c r : records) {
            Account child = [SELECT Id FROM Account LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result502 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result502(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result502 classify502(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result502(true, 'active');
            }
            when 'CLOSED' {
                return new Result502(true, 'done');
            }
            when else {
                return new Result502(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary503(Id parentId) {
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
     * Loads Account records for the given owners and flags the stale ones.
     */
    public static List<Account> loadStale504(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search505(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Contact WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync506(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/opportunity/' + i506(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i506(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch507(List<Case> records) {
        for (Case r : records) {
            Invoice__c child = [SELECT Id FROM Invoice__c LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result508 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result508(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result508 classify508(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result508(true, 'active');
            }
            when 'CLOSED' {
                return new Result508(true, 'done');
            }
            when else {
                return new Result508(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary509(Id parentId) {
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
    public static List<Invoice__c> loadStale510(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search511(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Project__c WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync512(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/account/' + i512(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i512(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch513(List<Contact> records) {
        for (Contact r : records) {
            Lead child = [SELECT Id FROM Lead LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result514 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result514(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result514 classify514(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result514(true, 'active');
            }
            when 'CLOSED' {
                return new Result514(true, 'done');
            }
            when else {
                return new Result514(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary515(Id parentId) {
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
    public static List<Lead> loadStale516(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search517(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Order__c WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync518(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/invoice__c/' + i518(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i518(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch519(List<Project__c> records) {
        for (Project__c r : records) {
            Opportunity child = [SELECT Id FROM Opportunity LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result520 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result520(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result520 classify520(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result520(true, 'active');
            }
            when 'CLOSED' {
                return new Result520(true, 'done');
            }
            when else {
                return new Result520(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary521(Id parentId) {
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
    public static List<Opportunity> loadStale522(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search523(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Case WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync524(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/lead/' + i524(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i524(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch525(List<Order__c> records) {
        for (Order__c r : records) {
            Account child = [SELECT Id FROM Account LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result526 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result526(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result526 classify526(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result526(true, 'active');
            }
            when 'CLOSED' {
                return new Result526(true, 'done');
            }
            when else {
                return new Result526(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary527(Id parentId) {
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
     * Loads Account records for the given owners and flags the stale ones.
     */
    public static List<Account> loadStale528(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search529(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Contact WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync530(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/opportunity/' + i530(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i530(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch531(List<Case> records) {
        for (Case r : records) {
            Invoice__c child = [SELECT Id FROM Invoice__c LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result532 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result532(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result532 classify532(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result532(true, 'active');
            }
            when 'CLOSED' {
                return new Result532(true, 'done');
            }
            when else {
                return new Result532(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary533(Id parentId) {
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
    public static List<Invoice__c> loadStale534(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search535(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Project__c WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync536(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/account/' + i536(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i536(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch537(List<Contact> records) {
        for (Contact r : records) {
            Lead child = [SELECT Id FROM Lead LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result538 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result538(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result538 classify538(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result538(true, 'active');
            }
            when 'CLOSED' {
                return new Result538(true, 'done');
            }
            when else {
                return new Result538(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary539(Id parentId) {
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
    public static List<Lead> loadStale540(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search541(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Order__c WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync542(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/invoice__c/' + i542(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i542(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch543(List<Project__c> records) {
        for (Project__c r : records) {
            Opportunity child = [SELECT Id FROM Opportunity LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result544 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result544(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result544 classify544(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result544(true, 'active');
            }
            when 'CLOSED' {
                return new Result544(true, 'done');
            }
            when else {
                return new Result544(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary545(Id parentId) {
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
    public static List<Opportunity> loadStale546(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search547(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Case WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync548(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/lead/' + i548(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i548(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch549(List<Order__c> records) {
        for (Order__c r : records) {
            Account child = [SELECT Id FROM Account LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result550 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result550(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result550 classify550(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result550(true, 'active');
            }
            when 'CLOSED' {
                return new Result550(true, 'done');
            }
            when else {
                return new Result550(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary551(Id parentId) {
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
     * Loads Account records for the given owners and flags the stale ones.
     */
    public static List<Account> loadStale552(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search553(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Contact WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync554(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/opportunity/' + i554(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i554(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch555(List<Case> records) {
        for (Case r : records) {
            Invoice__c child = [SELECT Id FROM Invoice__c LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result556 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result556(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result556 classify556(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result556(true, 'active');
            }
            when 'CLOSED' {
                return new Result556(true, 'done');
            }
            when else {
                return new Result556(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary557(Id parentId) {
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
    public static List<Invoice__c> loadStale558(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search559(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Project__c WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync560(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/account/' + i560(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i560(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch561(List<Contact> records) {
        for (Contact r : records) {
            Lead child = [SELECT Id FROM Lead LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result562 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result562(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result562 classify562(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result562(true, 'active');
            }
            when 'CLOSED' {
                return new Result562(true, 'done');
            }
            when else {
                return new Result562(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary563(Id parentId) {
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
    public static List<Lead> loadStale564(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search565(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Order__c WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync566(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/invoice__c/' + i566(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i566(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch567(List<Project__c> records) {
        for (Project__c r : records) {
            Opportunity child = [SELECT Id FROM Opportunity LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result568 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result568(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result568 classify568(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result568(true, 'active');
            }
            when 'CLOSED' {
                return new Result568(true, 'done');
            }
            when else {
                return new Result568(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary569(Id parentId) {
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
    public static List<Opportunity> loadStale570(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search571(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Case WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync572(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/lead/' + i572(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i572(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch573(List<Order__c> records) {
        for (Order__c r : records) {
            Account child = [SELECT Id FROM Account LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result574 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result574(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result574 classify574(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result574(true, 'active');
            }
            when 'CLOSED' {
                return new Result574(true, 'done');
            }
            when else {
                return new Result574(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary575(Id parentId) {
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
     * Loads Account records for the given owners and flags the stale ones.
     */
    public static List<Account> loadStale576(Set<Id> ownerIds, Integer days) {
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

    public void broken( {
        Integer x = ;
    }
}
