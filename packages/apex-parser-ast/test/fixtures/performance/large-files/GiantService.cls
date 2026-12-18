/**
 * GiantService: generated for performance testing.
 */
public with sharing class GiantService {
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

    public List<SObject> search577(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Contact WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync578(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/opportunity/' + i578(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i578(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch579(List<Case> records) {
        for (Case r : records) {
            Invoice__c child = [SELECT Id FROM Invoice__c LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result580 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result580(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result580 classify580(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result580(true, 'active');
            }
            when 'CLOSED' {
                return new Result580(true, 'done');
            }
            when else {
                return new Result580(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary581(Id parentId) {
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
    public static List<Invoice__c> loadStale582(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search583(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Project__c WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync584(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/account/' + i584(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i584(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch585(List<Contact> records) {
        for (Contact r : records) {
            Lead child = [SELECT Id FROM Lead LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result586 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result586(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result586 classify586(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result586(true, 'active');
            }
            when 'CLOSED' {
                return new Result586(true, 'done');
            }
            when else {
                return new Result586(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary587(Id parentId) {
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
    public static List<Lead> loadStale588(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search589(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Order__c WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync590(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/invoice__c/' + i590(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i590(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch591(List<Project__c> records) {
        for (Project__c r : records) {
            Opportunity child = [SELECT Id FROM Opportunity LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result592 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result592(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result592 classify592(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result592(true, 'active');
            }
            when 'CLOSED' {
                return new Result592(true, 'done');
            }
            when else {
                return new Result592(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary593(Id parentId) {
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
    public static List<Opportunity> loadStale594(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search595(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Case WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync596(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/lead/' + i596(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i596(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch597(List<Order__c> records) {
        for (Order__c r : records) {
            Account child = [SELECT Id FROM Account LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result598 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result598(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result598 classify598(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result598(true, 'active');
            }
            when 'CLOSED' {
                return new Result598(true, 'done');
            }
            when else {
                return new Result598(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary599(Id parentId) {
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
    public static List<Account> loadStale600(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search601(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Contact WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync602(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/opportunity/' + i602(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i602(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch603(List<Case> records) {
        for (Case r : records) {
            Invoice__c child = [SELECT Id FROM Invoice__c LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result604 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result604(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result604 classify604(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result604(true, 'active');
            }
            when 'CLOSED' {
                return new Result604(true, 'done');
            }
            when else {
                return new Result604(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary605(Id parentId) {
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
    public static List<Invoice__c> loadStale606(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search607(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Project__c WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync608(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/account/' + i608(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i608(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch609(List<Contact> records) {
        for (Contact r : records) {
            Lead child = [SELECT Id FROM Lead LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result610 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result610(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result610 classify610(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result610(true, 'active');
            }
            when 'CLOSED' {
                return new Result610(true, 'done');
            }
            when else {
                return new Result610(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary611(Id parentId) {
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
    public static List<Lead> loadStale612(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search613(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Order__c WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync614(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/invoice__c/' + i614(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i614(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch615(List<Project__c> records) {
        for (Project__c r : records) {
            Opportunity child = [SELECT Id FROM Opportunity LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result616 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result616(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result616 classify616(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result616(true, 'active');
            }
            when 'CLOSED' {
                return new Result616(true, 'done');
            }
            when else {
                return new Result616(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary617(Id parentId) {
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
    public static List<Opportunity> loadStale618(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search619(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Case WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync620(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/lead/' + i620(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i620(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch621(List<Order__c> records) {
        for (Order__c r : records) {
            Account child = [SELECT Id FROM Account LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result622 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result622(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result622 classify622(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result622(true, 'active');
            }
            when 'CLOSED' {
                return new Result622(true, 'done');
            }
            when else {
                return new Result622(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary623(Id parentId) {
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
    public static List<Account> loadStale624(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search625(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Contact WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync626(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/opportunity/' + i626(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i626(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch627(List<Case> records) {
        for (Case r : records) {
            Invoice__c child = [SELECT Id FROM Invoice__c LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result628 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result628(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result628 classify628(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result628(true, 'active');
            }
            when 'CLOSED' {
                return new Result628(true, 'done');
            }
            when else {
                return new Result628(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary629(Id parentId) {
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
    public static List<Invoice__c> loadStale630(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search631(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Project__c WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync632(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/account/' + i632(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i632(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch633(List<Contact> records) {
        for (Contact r : records) {
            Lead child = [SELECT Id FROM Lead LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result634 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result634(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result634 classify634(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result634(true, 'active');
            }
            when 'CLOSED' {
                return new Result634(true, 'done');
            }
            when else {
                return new Result634(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary635(Id parentId) {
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
    public static List<Lead> loadStale636(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search637(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Order__c WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync638(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/invoice__c/' + i638(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i638(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch639(List<Project__c> records) {
        for (Project__c r : records) {
            Opportunity child = [SELECT Id FROM Opportunity LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result640 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result640(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result640 classify640(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result640(true, 'active');
            }
            when 'CLOSED' {
                return new Result640(true, 'done');
            }
            when else {
                return new Result640(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary641(Id parentId) {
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
    public static List<Opportunity> loadStale642(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search643(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Case WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync644(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/lead/' + i644(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i644(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch645(List<Order__c> records) {
        for (Order__c r : records) {
            Account child = [SELECT Id FROM Account LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result646 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result646(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result646 classify646(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result646(true, 'active');
            }
            when 'CLOSED' {
                return new Result646(true, 'done');
            }
            when else {
                return new Result646(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary647(Id parentId) {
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
    public static List<Account> loadStale648(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search649(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Contact WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync650(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/opportunity/' + i650(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i650(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch651(List<Case> records) {
        for (Case r : records) {
            Invoice__c child = [SELECT Id FROM Invoice__c LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result652 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result652(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result652 classify652(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result652(true, 'active');
            }
            when 'CLOSED' {
                return new Result652(true, 'done');
            }
            when else {
                return new Result652(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary653(Id parentId) {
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
    public static List<Invoice__c> loadStale654(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search655(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Project__c WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync656(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/account/' + i656(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i656(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch657(List<Contact> records) {
        for (Contact r : records) {
            Lead child = [SELECT Id FROM Lead LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result658 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result658(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result658 classify658(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result658(true, 'active');
            }
            when 'CLOSED' {
                return new Result658(true, 'done');
            }
            when else {
                return new Result658(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary659(Id parentId) {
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
    public static List<Lead> loadStale660(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search661(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Order__c WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync662(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/invoice__c/' + i662(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i662(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch663(List<Project__c> records) {
        for (Project__c r : records) {
            Opportunity child = [SELECT Id FROM Opportunity LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result664 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result664(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result664 classify664(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result664(true, 'active');
            }
            when 'CLOSED' {
                return new Result664(true, 'done');
            }
            when else {
                return new Result664(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary665(Id parentId) {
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
    public static List<Opportunity> loadStale666(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search667(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Case WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync668(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/lead/' + i668(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i668(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch669(List<Order__c> records) {
        for (Order__c r : records) {
            Account child = [SELECT Id FROM Account LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result670 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result670(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result670 classify670(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result670(true, 'active');
            }
            when 'CLOSED' {
                return new Result670(true, 'done');
            }
            when else {
                return new Result670(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary671(Id parentId) {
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
    public static List<Account> loadStale672(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search673(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Contact WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync674(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/opportunity/' + i674(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i674(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch675(List<Case> records) {
        for (Case r : records) {
            Invoice__c child = [SELECT Id FROM Invoice__c LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result676 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result676(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result676 classify676(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result676(true, 'active');
            }
            when 'CLOSED' {
                return new Result676(true, 'done');
            }
            when else {
                return new Result676(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary677(Id parentId) {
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
    public static List<Invoice__c> loadStale678(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search679(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Project__c WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync680(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/account/' + i680(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i680(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch681(List<Contact> records) {
        for (Contact r : records) {
            Lead child = [SELECT Id FROM Lead LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result682 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result682(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result682 classify682(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result682(true, 'active');
            }
            when 'CLOSED' {
                return new Result682(true, 'done');
            }
            when else {
                return new Result682(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary683(Id parentId) {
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
    public static List<Lead> loadStale684(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search685(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Order__c WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync686(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/invoice__c/' + i686(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i686(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch687(List<Project__c> records) {
        for (Project__c r : records) {
            Opportunity child = [SELECT Id FROM Opportunity LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result688 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result688(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result688 classify688(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result688(true, 'active');
            }
            when 'CLOSED' {
                return new Result688(true, 'done');
            }
            when else {
                return new Result688(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary689(Id parentId) {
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
    public static List<Opportunity> loadStale690(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search691(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Case WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync692(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/lead/' + i692(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i692(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch693(List<Order__c> records) {
        for (Order__c r : records) {
            Account child = [SELECT Id FROM Account LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result694 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result694(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result694 classify694(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result694(true, 'active');
            }
            when 'CLOSED' {
                return new Result694(true, 'done');
            }
            when else {
                return new Result694(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary695(Id parentId) {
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
    public static List<Account> loadStale696(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search697(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Contact WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync698(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/opportunity/' + i698(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i698(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch699(List<Case> records) {
        for (Case r : records) {
            Invoice__c child = [SELECT Id FROM Invoice__c LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result700 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result700(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result700 classify700(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result700(true, 'active');
            }
            when 'CLOSED' {
                return new Result700(true, 'done');
            }
            when else {
                return new Result700(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary701(Id parentId) {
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
    public static List<Invoice__c> loadStale702(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search703(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Project__c WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync704(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/account/' + i704(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i704(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch705(List<Contact> records) {
        for (Contact r : records) {
            Lead child = [SELECT Id FROM Lead LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result706 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result706(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result706 classify706(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result706(true, 'active');
            }
            when 'CLOSED' {
                return new Result706(true, 'done');
            }
            when else {
                return new Result706(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary707(Id parentId) {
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
    public static List<Lead> loadStale708(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search709(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Order__c WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync710(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/invoice__c/' + i710(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i710(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch711(List<Project__c> records) {
        for (Project__c r : records) {
            Opportunity child = [SELECT Id FROM Opportunity LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result712 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result712(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result712 classify712(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result712(true, 'active');
            }
            when 'CLOSED' {
                return new Result712(true, 'done');
            }
            when else {
                return new Result712(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary713(Id parentId) {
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
    public static List<Opportunity> loadStale714(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search715(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Case WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync716(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/lead/' + i716(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i716(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch717(List<Order__c> records) {
        for (Order__c r : records) {
            Account child = [SELECT Id FROM Account LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result718 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result718(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result718 classify718(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result718(true, 'active');
            }
            when 'CLOSED' {
                return new Result718(true, 'done');
            }
            when else {
                return new Result718(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary719(Id parentId) {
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
    public static List<Account> loadStale720(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search721(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Contact WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync722(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/opportunity/' + i722(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i722(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch723(List<Case> records) {
        for (Case r : records) {
            Invoice__c child = [SELECT Id FROM Invoice__c LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result724 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result724(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result724 classify724(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result724(true, 'active');
            }
            when 'CLOSED' {
                return new Result724(true, 'done');
            }
            when else {
                return new Result724(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary725(Id parentId) {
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
    public static List<Invoice__c> loadStale726(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search727(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Project__c WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync728(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/account/' + i728(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i728(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch729(List<Contact> records) {
        for (Contact r : records) {
            Lead child = [SELECT Id FROM Lead LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result730 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result730(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result730 classify730(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result730(true, 'active');
            }
            when 'CLOSED' {
                return new Result730(true, 'done');
            }
            when else {
                return new Result730(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary731(Id parentId) {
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
    public static List<Lead> loadStale732(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search733(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Order__c WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync734(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/invoice__c/' + i734(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i734(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch735(List<Project__c> records) {
        for (Project__c r : records) {
            Opportunity child = [SELECT Id FROM Opportunity LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result736 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result736(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result736 classify736(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result736(true, 'active');
            }
            when 'CLOSED' {
                return new Result736(true, 'done');
            }
            when else {
                return new Result736(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary737(Id parentId) {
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
    public static List<Opportunity> loadStale738(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search739(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Case WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync740(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/lead/' + i740(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i740(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch741(List<Order__c> records) {
        for (Order__c r : records) {
            Account child = [SELECT Id FROM Account LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result742 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result742(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result742 classify742(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result742(true, 'active');
            }
            when 'CLOSED' {
                return new Result742(true, 'done');
            }
            when else {
                return new Result742(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary743(Id parentId) {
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
    public static List<Account> loadStale744(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search745(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Contact WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync746(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/opportunity/' + i746(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i746(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch747(List<Case> records) {
        for (Case r : records) {
            Invoice__c child = [SELECT Id FROM Invoice__c LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result748 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result748(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result748 classify748(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result748(true, 'active');
            }
            when 'CLOSED' {
                return new Result748(true, 'done');
            }
            when else {
                return new Result748(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary749(Id parentId) {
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
    public static List<Invoice__c> loadStale750(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search751(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Project__c WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync752(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/account/' + i752(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i752(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch753(List<Contact> records) {
        for (Contact r : records) {
            Lead child = [SELECT Id FROM Lead LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result754 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result754(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result754 classify754(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result754(true, 'active');
            }
            when 'CLOSED' {
                return new Result754(true, 'done');
            }
            when else {
                return new Result754(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary755(Id parentId) {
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
    public static List<Lead> loadStale756(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search757(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Order__c WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync758(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/invoice__c/' + i758(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i758(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch759(List<Project__c> records) {
        for (Project__c r : records) {
            Opportunity child = [SELECT Id FROM Opportunity LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result760 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result760(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result760 classify760(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result760(true, 'active');
            }
            when 'CLOSED' {
                return new Result760(true, 'done');
            }
            when else {
                return new Result760(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary761(Id parentId) {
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
    public static List<Opportunity> loadStale762(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search763(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Case WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync764(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/lead/' + i764(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i764(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch765(List<Order__c> records) {
        for (Order__c r : records) {
            Account child = [SELECT Id FROM Account LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result766 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result766(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result766 classify766(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result766(true, 'active');
            }
            when 'CLOSED' {
                return new Result766(true, 'done');
            }
            when else {
                return new Result766(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary767(Id parentId) {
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
    public static List<Account> loadStale768(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search769(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Contact WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync770(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/opportunity/' + i770(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i770(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch771(List<Case> records) {
        for (Case r : records) {
            Invoice__c child = [SELECT Id FROM Invoice__c LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result772 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result772(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result772 classify772(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result772(true, 'active');
            }
            when 'CLOSED' {
                return new Result772(true, 'done');
            }
            when else {
                return new Result772(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary773(Id parentId) {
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
    public static List<Invoice__c> loadStale774(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search775(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Project__c WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync776(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/account/' + i776(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i776(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch777(List<Contact> records) {
        for (Contact r : records) {
            Lead child = [SELECT Id FROM Lead LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result778 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result778(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result778 classify778(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result778(true, 'active');
            }
            when 'CLOSED' {
                return new Result778(true, 'done');
            }
            when else {
                return new Result778(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary779(Id parentId) {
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
    public static List<Lead> loadStale780(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search781(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Order__c WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync782(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/invoice__c/' + i782(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i782(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch783(List<Project__c> records) {
        for (Project__c r : records) {
            Opportunity child = [SELECT Id FROM Opportunity LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result784 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result784(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result784 classify784(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result784(true, 'active');
            }
            when 'CLOSED' {
                return new Result784(true, 'done');
            }
            when else {
                return new Result784(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary785(Id parentId) {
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
    public static List<Opportunity> loadStale786(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search787(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Case WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync788(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/lead/' + i788(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i788(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch789(List<Order__c> records) {
        for (Order__c r : records) {
            Account child = [SELECT Id FROM Account LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result790 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result790(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result790 classify790(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result790(true, 'active');
            }
            when 'CLOSED' {
                return new Result790(true, 'done');
            }
            when else {
                return new Result790(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary791(Id parentId) {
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
    public static List<Account> loadStale792(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search793(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Contact WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync794(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/opportunity/' + i794(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i794(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch795(List<Case> records) {
        for (Case r : records) {
            Invoice__c child = [SELECT Id FROM Invoice__c LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result796 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result796(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result796 classify796(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result796(true, 'active');
            }
            when 'CLOSED' {
                return new Result796(true, 'done');
            }
            when else {
                return new Result796(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary797(Id parentId) {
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
    public static List<Invoice__c> loadStale798(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search799(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Project__c WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync800(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/account/' + i800(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i800(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch801(List<Contact> records) {
        for (Contact r : records) {
            Lead child = [SELECT Id FROM Lead LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result802 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result802(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result802 classify802(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result802(true, 'active');
            }
            when 'CLOSED' {
                return new Result802(true, 'done');
            }
            when else {
                return new Result802(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary803(Id parentId) {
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
    public static List<Lead> loadStale804(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search805(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Order__c WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync806(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/invoice__c/' + i806(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i806(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch807(List<Project__c> records) {
        for (Project__c r : records) {
            Opportunity child = [SELECT Id FROM Opportunity LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result808 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result808(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result808 classify808(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result808(true, 'active');
            }
            when 'CLOSED' {
                return new Result808(true, 'done');
            }
            when else {
                return new Result808(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary809(Id parentId) {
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
    public static List<Opportunity> loadStale810(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search811(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Case WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync812(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/lead/' + i812(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i812(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch813(List<Order__c> records) {
        for (Order__c r : records) {
            Account child = [SELECT Id FROM Account LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result814 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result814(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result814 classify814(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result814(true, 'active');
            }
            when 'CLOSED' {
                return new Result814(true, 'done');
            }
            when else {
                return new Result814(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary815(Id parentId) {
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
    public static List<Account> loadStale816(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search817(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Contact WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync818(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/opportunity/' + i818(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i818(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch819(List<Case> records) {
        for (Case r : records) {
            Invoice__c child = [SELECT Id FROM Invoice__c LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result820 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result820(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result820 classify820(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result820(true, 'active');
            }
            when 'CLOSED' {
                return new Result820(true, 'done');
            }
            when else {
                return new Result820(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary821(Id parentId) {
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
    public static List<Invoice__c> loadStale822(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search823(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Project__c WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync824(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/account/' + i824(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i824(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch825(List<Contact> records) {
        for (Contact r : records) {
            Lead child = [SELECT Id FROM Lead LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result826 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result826(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result826 classify826(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result826(true, 'active');
            }
            when 'CLOSED' {
                return new Result826(true, 'done');
            }
            when else {
                return new Result826(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary827(Id parentId) {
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
    public static List<Lead> loadStale828(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search829(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Order__c WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync830(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/invoice__c/' + i830(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i830(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch831(List<Project__c> records) {
        for (Project__c r : records) {
            Opportunity child = [SELECT Id FROM Opportunity LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result832 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result832(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result832 classify832(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result832(true, 'active');
            }
            when 'CLOSED' {
                return new Result832(true, 'done');
            }
            when else {
                return new Result832(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary833(Id parentId) {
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
    public static List<Opportunity> loadStale834(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search835(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Case WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync836(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/lead/' + i836(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i836(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch837(List<Order__c> records) {
        for (Order__c r : records) {
            Account child = [SELECT Id FROM Account LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result838 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result838(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result838 classify838(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result838(true, 'active');
            }
            when 'CLOSED' {
                return new Result838(true, 'done');
            }
            when else {
                return new Result838(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary839(Id parentId) {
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
    public static List<Account> loadStale840(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search841(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Contact WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync842(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/opportunity/' + i842(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i842(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch843(List<Case> records) {
        for (Case r : records) {
            Invoice__c child = [SELECT Id FROM Invoice__c LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result844 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result844(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result844 classify844(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result844(true, 'active');
            }
            when 'CLOSED' {
                return new Result844(true, 'done');
            }
            when else {
                return new Result844(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary845(Id parentId) {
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
    public static List<Invoice__c> loadStale846(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search847(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Project__c WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync848(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/account/' + i848(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i848(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch849(List<Contact> records) {
        for (Contact r : records) {
            Lead child = [SELECT Id FROM Lead LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result850 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result850(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result850 classify850(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result850(true, 'active');
            }
            when 'CLOSED' {
                return new Result850(true, 'done');
            }
            when else {
                return new Result850(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary851(Id parentId) {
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
    public static List<Lead> loadStale852(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search853(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Order__c WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync854(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/invoice__c/' + i854(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i854(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch855(List<Project__c> records) {
        for (Project__c r : records) {
            Opportunity child = [SELECT Id FROM Opportunity LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result856 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result856(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result856 classify856(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result856(true, 'active');
            }
            when 'CLOSED' {
                return new Result856(true, 'done');
            }
            when else {
                return new Result856(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary857(Id parentId) {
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
    public static List<Opportunity> loadStale858(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search859(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Case WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync860(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/lead/' + i860(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i860(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch861(List<Order__c> records) {
        for (Order__c r : records) {
            Account child = [SELECT Id FROM Account LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result862 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result862(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result862 classify862(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result862(true, 'active');
            }
            when 'CLOSED' {
                return new Result862(true, 'done');
            }
            when else {
                return new Result862(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary863(Id parentId) {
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
    public static List<Account> loadStale864(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search865(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Contact WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync866(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/opportunity/' + i866(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i866(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch867(List<Case> records) {
        for (Case r : records) {
            Invoice__c child = [SELECT Id FROM Invoice__c LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result868 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result868(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result868 classify868(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result868(true, 'active');
            }
            when 'CLOSED' {
                return new Result868(true, 'done');
            }
            when else {
                return new Result868(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary869(Id parentId) {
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
    public static List<Invoice__c> loadStale870(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search871(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Project__c WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync872(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/account/' + i872(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i872(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch873(List<Contact> records) {
        for (Contact r : records) {
            Lead child = [SELECT Id FROM Lead LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result874 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result874(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result874 classify874(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result874(true, 'active');
            }
            when 'CLOSED' {
                return new Result874(true, 'done');
            }
            when else {
                return new Result874(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary875(Id parentId) {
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
    public static List<Lead> loadStale876(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search877(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Order__c WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync878(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/invoice__c/' + i878(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i878(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch879(List<Project__c> records) {
        for (Project__c r : records) {
            Opportunity child = [SELECT Id FROM Opportunity LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result880 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result880(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result880 classify880(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result880(true, 'active');
            }
            when 'CLOSED' {
                return new Result880(true, 'done');
            }
            when else {
                return new Result880(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary881(Id parentId) {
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
    public static List<Opportunity> loadStale882(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search883(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Case WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync884(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/lead/' + i884(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i884(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch885(List<Order__c> records) {
        for (Order__c r : records) {
            Account child = [SELECT Id FROM Account LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result886 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result886(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result886 classify886(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result886(true, 'active');
            }
            when 'CLOSED' {
                return new Result886(true, 'done');
            }
            when else {
                return new Result886(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary887(Id parentId) {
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
    public static List<Account> loadStale888(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search889(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Contact WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync890(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/opportunity/' + i890(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i890(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch891(List<Case> records) {
        for (Case r : records) {
            Invoice__c child = [SELECT Id FROM Invoice__c LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result892 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result892(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result892 classify892(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result892(true, 'active');
            }
            when 'CLOSED' {
                return new Result892(true, 'done');
            }
            when else {
                return new Result892(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary893(Id parentId) {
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
    public static List<Invoice__c> loadStale894(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search895(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Project__c WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync896(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/account/' + i896(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i896(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch897(List<Contact> records) {
        for (Contact r : records) {
            Lead child = [SELECT Id FROM Lead LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result898 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result898(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result898 classify898(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result898(true, 'active');
            }
            when 'CLOSED' {
                return new Result898(true, 'done');
            }
            when else {
                return new Result898(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary899(Id parentId) {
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
    public static List<Lead> loadStale900(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search901(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Order__c WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync902(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/invoice__c/' + i902(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i902(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch903(List<Project__c> records) {
        for (Project__c r : records) {
            Opportunity child = [SELECT Id FROM Opportunity LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result904 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result904(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result904 classify904(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result904(true, 'active');
            }
            when 'CLOSED' {
                return new Result904(true, 'done');
            }
            when else {
                return new Result904(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary905(Id parentId) {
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
    public static List<Opportunity> loadStale906(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search907(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Case WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync908(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/lead/' + i908(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i908(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch909(List<Order__c> records) {
        for (Order__c r : records) {
            Account child = [SELECT Id FROM Account LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result910 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result910(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result910 classify910(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result910(true, 'active');
            }
            when 'CLOSED' {
                return new Result910(true, 'done');
            }
            when else {
                return new Result910(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary911(Id parentId) {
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
    public static List<Account> loadStale912(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search913(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Contact WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync914(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/opportunity/' + i914(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i914(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch915(List<Case> records) {
        for (Case r : records) {
            Invoice__c child = [SELECT Id FROM Invoice__c LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result916 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result916(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result916 classify916(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result916(true, 'active');
            }
            when 'CLOSED' {
                return new Result916(true, 'done');
            }
            when else {
                return new Result916(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary917(Id parentId) {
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
    public static List<Invoice__c> loadStale918(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search919(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Project__c WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync920(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/account/' + i920(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i920(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch921(List<Contact> records) {
        for (Contact r : records) {
            Lead child = [SELECT Id FROM Lead LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result922 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result922(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result922 classify922(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result922(true, 'active');
            }
            when 'CLOSED' {
                return new Result922(true, 'done');
            }
            when else {
                return new Result922(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary923(Id parentId) {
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
    public static List<Lead> loadStale924(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search925(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Order__c WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync926(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/invoice__c/' + i926(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i926(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch927(List<Project__c> records) {
        for (Project__c r : records) {
            Opportunity child = [SELECT Id FROM Opportunity LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result928 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result928(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result928 classify928(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result928(true, 'active');
            }
            when 'CLOSED' {
                return new Result928(true, 'done');
            }
            when else {
                return new Result928(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary929(Id parentId) {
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
    public static List<Opportunity> loadStale930(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search931(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Case WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync932(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/lead/' + i932(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i932(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch933(List<Order__c> records) {
        for (Order__c r : records) {
            Account child = [SELECT Id FROM Account LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result934 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result934(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result934 classify934(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result934(true, 'active');
            }
            when 'CLOSED' {
                return new Result934(true, 'done');
            }
            when else {
                return new Result934(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary935(Id parentId) {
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
    public static List<Account> loadStale936(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search937(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Contact WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync938(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/opportunity/' + i938(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i938(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch939(List<Case> records) {
        for (Case r : records) {
            Invoice__c child = [SELECT Id FROM Invoice__c LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result940 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result940(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result940 classify940(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result940(true, 'active');
            }
            when 'CLOSED' {
                return new Result940(true, 'done');
            }
            when else {
                return new Result940(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary941(Id parentId) {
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
    public static List<Invoice__c> loadStale942(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search943(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Project__c WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync944(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/account/' + i944(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i944(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch945(List<Contact> records) {
        for (Contact r : records) {
            Lead child = [SELECT Id FROM Lead LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result946 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result946(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result946 classify946(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result946(true, 'active');
            }
            when 'CLOSED' {
                return new Result946(true, 'done');
            }
            when else {
                return new Result946(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary947(Id parentId) {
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
    public static List<Lead> loadStale948(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search949(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Order__c WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync950(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/invoice__c/' + i950(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i950(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch951(List<Project__c> records) {
        for (Project__c r : records) {
            Opportunity child = [SELECT Id FROM Opportunity LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result952 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result952(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result952 classify952(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result952(true, 'active');
            }
            when 'CLOSED' {
                return new Result952(true, 'done');
            }
            when else {
                return new Result952(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary953(Id parentId) {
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
    public static List<Opportunity> loadStale954(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search955(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Case WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync956(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/lead/' + i956(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i956(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch957(List<Order__c> records) {
        for (Order__c r : records) {
            Account child = [SELECT Id FROM Account LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result958 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result958(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result958 classify958(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result958(true, 'active');
            }
            when 'CLOSED' {
                return new Result958(true, 'done');
            }
            when else {
                return new Result958(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary959(Id parentId) {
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
    public static List<Account> loadStale960(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search961(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Contact WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync962(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/opportunity/' + i962(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i962(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch963(List<Case> records) {
        for (Case r : records) {
            Invoice__c child = [SELECT Id FROM Invoice__c LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result964 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result964(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result964 classify964(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result964(true, 'active');
            }
            when 'CLOSED' {
                return new Result964(true, 'done');
            }
            when else {
                return new Result964(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary965(Id parentId) {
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
    public static List<Invoice__c> loadStale966(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search967(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Project__c WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync968(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/account/' + i968(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i968(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch969(List<Contact> records) {
        for (Contact r : records) {
            Lead child = [SELECT Id FROM Lead LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result970 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result970(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result970 classify970(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result970(true, 'active');
            }
            when 'CLOSED' {
                return new Result970(true, 'done');
            }
            when else {
                return new Result970(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary971(Id parentId) {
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
    public static List<Lead> loadStale972(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search973(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Order__c WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync974(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/invoice__c/' + i974(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i974(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch975(List<Project__c> records) {
        for (Project__c r : records) {
            Opportunity child = [SELECT Id FROM Opportunity LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result976 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result976(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result976 classify976(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result976(true, 'active');
            }
            when 'CLOSED' {
                return new Result976(true, 'done');
            }
            when else {
                return new Result976(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary977(Id parentId) {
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
    public static List<Opportunity> loadStale978(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search979(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Case WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync980(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/lead/' + i980(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i980(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch981(List<Order__c> records) {
        for (Order__c r : records) {
            Account child = [SELECT Id FROM Account LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result982 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result982(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result982 classify982(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result982(true, 'active');
            }
            when 'CLOSED' {
                return new Result982(true, 'done');
            }
            when else {
                return new Result982(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary983(Id parentId) {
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
    public static List<Account> loadStale984(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search985(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Contact WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync986(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/opportunity/' + i986(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i986(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch987(List<Case> records) {
        for (Case r : records) {
            Invoice__c child = [SELECT Id FROM Invoice__c LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result988 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result988(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result988 classify988(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result988(true, 'active');
            }
            when 'CLOSED' {
                return new Result988(true, 'done');
            }
            when else {
                return new Result988(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary989(Id parentId) {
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
    public static List<Invoice__c> loadStale990(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search991(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Project__c WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync992(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/account/' + i992(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i992(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch993(List<Contact> records) {
        for (Contact r : records) {
            Lead child = [SELECT Id FROM Lead LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result994 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result994(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result994 classify994(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result994(true, 'active');
            }
            when 'CLOSED' {
                return new Result994(true, 'done');
            }
            when else {
                return new Result994(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary995(Id parentId) {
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
    public static List<Lead> loadStale996(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search997(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Order__c WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync998(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/invoice__c/' + i998(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i998(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch999(List<Project__c> records) {
        for (Project__c r : records) {
            Opportunity child = [SELECT Id FROM Opportunity LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result1000 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result1000(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result1000 classify1000(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result1000(true, 'active');
            }
            when 'CLOSED' {
                return new Result1000(true, 'done');
            }
            when else {
                return new Result1000(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary1001(Id parentId) {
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
    public static List<Opportunity> loadStale1002(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search1003(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Case WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync1004(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/lead/' + i1004(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i1004(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch1005(List<Order__c> records) {
        for (Order__c r : records) {
            Account child = [SELECT Id FROM Account LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result1006 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result1006(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result1006 classify1006(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result1006(true, 'active');
            }
            when 'CLOSED' {
                return new Result1006(true, 'done');
            }
            when else {
                return new Result1006(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary1007(Id parentId) {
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
    public static List<Account> loadStale1008(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search1009(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Contact WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync1010(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/opportunity/' + i1010(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i1010(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch1011(List<Case> records) {
        for (Case r : records) {
            Invoice__c child = [SELECT Id FROM Invoice__c LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result1012 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result1012(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result1012 classify1012(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result1012(true, 'active');
            }
            when 'CLOSED' {
                return new Result1012(true, 'done');
            }
            when else {
                return new Result1012(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary1013(Id parentId) {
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
    public static List<Invoice__c> loadStale1014(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search1015(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Project__c WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync1016(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/account/' + i1016(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i1016(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch1017(List<Contact> records) {
        for (Contact r : records) {
            Lead child = [SELECT Id FROM Lead LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result1018 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result1018(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result1018 classify1018(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result1018(true, 'active');
            }
            when 'CLOSED' {
                return new Result1018(true, 'done');
            }
            when else {
                return new Result1018(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary1019(Id parentId) {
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
    public static List<Lead> loadStale1020(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search1021(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Order__c WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync1022(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/invoice__c/' + i1022(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i1022(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch1023(List<Project__c> records) {
        for (Project__c r : records) {
            Opportunity child = [SELECT Id FROM Opportunity LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result1024 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result1024(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result1024 classify1024(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result1024(true, 'active');
            }
            when 'CLOSED' {
                return new Result1024(true, 'done');
            }
            when else {
                return new Result1024(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary1025(Id parentId) {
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
    public static List<Opportunity> loadStale1026(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search1027(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Case WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync1028(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/lead/' + i1028(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i1028(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch1029(List<Order__c> records) {
        for (Order__c r : records) {
            Account child = [SELECT Id FROM Account LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result1030 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result1030(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result1030 classify1030(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result1030(true, 'active');
            }
            when 'CLOSED' {
                return new Result1030(true, 'done');
            }
            when else {
                return new Result1030(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary1031(Id parentId) {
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
    public static List<Account> loadStale1032(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search1033(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Contact WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync1034(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/opportunity/' + i1034(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i1034(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch1035(List<Case> records) {
        for (Case r : records) {
            Invoice__c child = [SELECT Id FROM Invoice__c LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result1036 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result1036(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result1036 classify1036(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result1036(true, 'active');
            }
            when 'CLOSED' {
                return new Result1036(true, 'done');
            }
            when else {
                return new Result1036(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary1037(Id parentId) {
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
    public static List<Invoice__c> loadStale1038(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search1039(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Project__c WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync1040(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/account/' + i1040(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i1040(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch1041(List<Contact> records) {
        for (Contact r : records) {
            Lead child = [SELECT Id FROM Lead LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result1042 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result1042(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result1042 classify1042(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result1042(true, 'active');
            }
            when 'CLOSED' {
                return new Result1042(true, 'done');
            }
            when else {
                return new Result1042(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary1043(Id parentId) {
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
    public static List<Lead> loadStale1044(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search1045(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Order__c WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync1046(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/invoice__c/' + i1046(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i1046(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch1047(List<Project__c> records) {
        for (Project__c r : records) {
            Opportunity child = [SELECT Id FROM Opportunity LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result1048 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result1048(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result1048 classify1048(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result1048(true, 'active');
            }
            when 'CLOSED' {
                return new Result1048(true, 'done');
            }
            when else {
                return new Result1048(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary1049(Id parentId) {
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
    public static List<Opportunity> loadStale1050(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search1051(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Case WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync1052(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/lead/' + i1052(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i1052(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch1053(List<Order__c> records) {
        for (Order__c r : records) {
            Account child = [SELECT Id FROM Account LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result1054 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result1054(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result1054 classify1054(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result1054(true, 'active');
            }
            when 'CLOSED' {
                return new Result1054(true, 'done');
            }
            when else {
                return new Result1054(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary1055(Id parentId) {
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
    public static List<Account> loadStale1056(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search1057(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Contact WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync1058(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/opportunity/' + i1058(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i1058(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch1059(List<Case> records) {
        for (Case r : records) {
            Invoice__c child = [SELECT Id FROM Invoice__c LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result1060 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result1060(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result1060 classify1060(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result1060(true, 'active');
            }
            when 'CLOSED' {
                return new Result1060(true, 'done');
            }
            when else {
                return new Result1060(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary1061(Id parentId) {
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
    public static List<Invoice__c> loadStale1062(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search1063(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Project__c WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync1064(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/account/' + i1064(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i1064(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch1065(List<Contact> records) {
        for (Contact r : records) {
            Lead child = [SELECT Id FROM Lead LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result1066 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result1066(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result1066 classify1066(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result1066(true, 'active');
            }
            when 'CLOSED' {
                return new Result1066(true, 'done');
            }
            when else {
                return new Result1066(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary1067(Id parentId) {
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
    public static List<Lead> loadStale1068(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search1069(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Order__c WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync1070(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/invoice__c/' + i1070(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i1070(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch1071(List<Project__c> records) {
        for (Project__c r : records) {
            Opportunity child = [SELECT Id FROM Opportunity LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result1072 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result1072(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result1072 classify1072(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result1072(true, 'active');
            }
            when 'CLOSED' {
                return new Result1072(true, 'done');
            }
            when else {
                return new Result1072(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary1073(Id parentId) {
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
    public static List<Opportunity> loadStale1074(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search1075(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Case WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync1076(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/lead/' + i1076(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i1076(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch1077(List<Order__c> records) {
        for (Order__c r : records) {
            Account child = [SELECT Id FROM Account LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result1078 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result1078(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result1078 classify1078(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result1078(true, 'active');
            }
            when 'CLOSED' {
                return new Result1078(true, 'done');
            }
            when else {
                return new Result1078(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary1079(Id parentId) {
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
    public static List<Account> loadStale1080(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search1081(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Contact WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync1082(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/opportunity/' + i1082(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i1082(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch1083(List<Case> records) {
        for (Case r : records) {
            Invoice__c child = [SELECT Id FROM Invoice__c LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result1084 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result1084(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result1084 classify1084(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result1084(true, 'active');
            }
            when 'CLOSED' {
                return new Result1084(true, 'done');
            }
            when else {
                return new Result1084(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary1085(Id parentId) {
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
    public static List<Invoice__c> loadStale1086(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search1087(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Project__c WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync1088(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/account/' + i1088(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i1088(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch1089(List<Contact> records) {
        for (Contact r : records) {
            Lead child = [SELECT Id FROM Lead LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result1090 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result1090(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result1090 classify1090(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result1090(true, 'active');
            }
            when 'CLOSED' {
                return new Result1090(true, 'done');
            }
            when else {
                return new Result1090(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary1091(Id parentId) {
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
    public static List<Lead> loadStale1092(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search1093(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Order__c WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync1094(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/invoice__c/' + i1094(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i1094(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch1095(List<Project__c> records) {
        for (Project__c r : records) {
            Opportunity child = [SELECT Id FROM Opportunity LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result1096 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result1096(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result1096 classify1096(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result1096(true, 'active');
            }
            when 'CLOSED' {
                return new Result1096(true, 'done');
            }
            when else {
                return new Result1096(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary1097(Id parentId) {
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
    public static List<Opportunity> loadStale1098(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search1099(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Case WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync1100(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/lead/' + i1100(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i1100(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch1101(List<Order__c> records) {
        for (Order__c r : records) {
            Account child = [SELECT Id FROM Account LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result1102 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result1102(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result1102 classify1102(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result1102(true, 'active');
            }
            when 'CLOSED' {
                return new Result1102(true, 'done');
            }
            when else {
                return new Result1102(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary1103(Id parentId) {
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
    public static List<Account> loadStale1104(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search1105(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Contact WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync1106(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/opportunity/' + i1106(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i1106(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch1107(List<Case> records) {
        for (Case r : records) {
            Invoice__c child = [SELECT Id FROM Invoice__c LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result1108 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result1108(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result1108 classify1108(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result1108(true, 'active');
            }
            when 'CLOSED' {
                return new Result1108(true, 'done');
            }
            when else {
                return new Result1108(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary1109(Id parentId) {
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
    public static List<Invoice__c> loadStale1110(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search1111(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Project__c WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync1112(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/account/' + i1112(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i1112(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch1113(List<Contact> records) {
        for (Contact r : records) {
            Lead child = [SELECT Id FROM Lead LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result1114 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result1114(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result1114 classify1114(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result1114(true, 'active');
            }
            when 'CLOSED' {
                return new Result1114(true, 'done');
            }
            when else {
                return new Result1114(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary1115(Id parentId) {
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
    public static List<Lead> loadStale1116(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search1117(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Order__c WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync1118(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/invoice__c/' + i1118(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i1118(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch1119(List<Project__c> records) {
        for (Project__c r : records) {
            Opportunity child = [SELECT Id FROM Opportunity LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result1120 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result1120(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result1120 classify1120(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result1120(true, 'active');
            }
            when 'CLOSED' {
                return new Result1120(true, 'done');
            }
            when else {
                return new Result1120(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary1121(Id parentId) {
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
    public static List<Opportunity> loadStale1122(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search1123(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Case WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync1124(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/lead/' + i1124(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i1124(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch1125(List<Order__c> records) {
        for (Order__c r : records) {
            Account child = [SELECT Id FROM Account LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result1126 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result1126(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result1126 classify1126(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result1126(true, 'active');
            }
            when 'CLOSED' {
                return new Result1126(true, 'done');
            }
            when else {
                return new Result1126(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary1127(Id parentId) {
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
    public static List<Account> loadStale1128(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search1129(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Contact WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync1130(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/opportunity/' + i1130(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i1130(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch1131(List<Case> records) {
        for (Case r : records) {
            Invoice__c child = [SELECT Id FROM Invoice__c LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result1132 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result1132(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result1132 classify1132(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result1132(true, 'active');
            }
            when 'CLOSED' {
                return new Result1132(true, 'done');
            }
            when else {
                return new Result1132(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary1133(Id parentId) {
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
    public static List<Invoice__c> loadStale1134(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search1135(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Project__c WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync1136(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/account/' + i1136(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i1136(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch1137(List<Contact> records) {
        for (Contact r : records) {
            Lead child = [SELECT Id FROM Lead LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result1138 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result1138(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result1138 classify1138(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result1138(true, 'active');
            }
            when 'CLOSED' {
                return new Result1138(true, 'done');
            }
            when else {
                return new Result1138(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary1139(Id parentId) {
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
    public static List<Lead> loadStale1140(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search1141(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Order__c WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync1142(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/invoice__c/' + i1142(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i1142(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch1143(List<Project__c> records) {
        for (Project__c r : records) {
            Opportunity child = [SELECT Id FROM Opportunity LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result1144 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result1144(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result1144 classify1144(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result1144(true, 'active');
            }
            when 'CLOSED' {
                return new Result1144(true, 'done');
            }
            when else {
                return new Result1144(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary1145(Id parentId) {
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
    public static List<Opportunity> loadStale1146(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search1147(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Case WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }

    @future(callout=true)
    public static void sync1148(Set<Id> ids) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_API/v2/lead/' + i1148(ids));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(ids));
        Http h = new Http();
        HttpResponse res = h.send(req);
        if (res.getStatusCode() != 200) {
            throw new CalloutException('Sync failed: ' + res.getStatus());
        }
    }

    private static String i1148(Set<Id> ids) {
        List<String> parts = new List<String>();
        for (Id x : ids) {
            parts.add(String.valueOf(x));
        }
        return String.join(parts, ',');
    }

    public void touch1149(List<Order__c> records) {
        for (Order__c r : records) {
            Account child = [SELECT Id FROM Account LIMIT 1];
            r.Description = 'touched ' + child.Id;
            update r;
        }
    }

    public class Result1150 {
        public Boolean ok;
        public String message;
        public List<Id> ids = new List<Id>();

        public Result1150(Boolean ok, String message) {
            this.ok = ok;
            this.message = message;
        }
    }

    public Result1150 classify1150(String status) {
        switch on status {
            when 'NEW', 'OPEN' {
                return new Result1150(true, 'active');
            }
            when 'CLOSED' {
                return new Result1150(true, 'done');
            }
            when else {
                return new Result1150(false, 'unknown: ' + status);
            }
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Map<String, Object>> summary1151(Id parentId) {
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
    public static List<Account> loadStale1152(Set<Id> ownerIds, Integer days) {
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

    public List<SObject> search1153(String term, String orderBy) {
        String safe = String.escapeSingleQuotes(term);
        String q = 'SELECT Id, Name FROM Contact WHERE Name LIKE \'%' + safe + '%\'';
        if (String.isNotBlank(orderBy)) {
            q += ' ORDER BY ' + orderBy;
        }
        q += ' LIMIT 50';
        return Database.query(q);
    }
}
