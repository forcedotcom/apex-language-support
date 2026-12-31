/**
 * BrokenMediumService: generated for performance testing.
 */
public with sharing class BrokenMediumService {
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

    public void broken( {
        Integer x = ;
    }
}
