/*
   Rules with a public facing point of entry are camelCase, internal rules are snake_case
   For skyQuery and parent-child trees: wrangler is built so that the parent can skyQuery its children for info at any time, but children only get information from their direct parent through event-passing to prevent race conditions 
*/
ruleset io.picolabs.wrangler {
  meta {
    name "Wrangler Core"
    description <<
      Wrangler Core Module,
      use example: "use module io.picolabs.wrangler alias wrangler".
      This Ruleset/Module provides a developer interface to the pico (persistent compute object).
      When a pico is created this ruleset will be installed to provide essential services.
    >>
    author "Pico Labs"

    provides skyQuery, picoQuery,
    channels, createChannel, updateChannel, deleteChannel, //channel
    discoveryChannel, filterBindingsForCaller, //discovery
    rulesetConfig, rulesetMeta, installedRIDs, picoSchema, rulesetSchema, channelSchema, schemaBindings, rulesetWarnings, //ruleset / schema
    children, parent_eci, name, myself, myDid, publicIntro, establishSubscription, establishRelationship, callerDid //pico

    shares skyQuery, picoQuery,
    channels, //channel
    discoveryChannel, filterBindingsForCaller, //discovery
    rulesetConfig, rulesetMeta, installedRIDs, picoSchema, rulesetSchema, channelSchema, schemaBindings, rulesetWarnings, //ruleset / schema
    children, parent_eci, name, myself, myDid, publicIntro, establishSubscription, establishRelationship, callerDid, id //pico
  }
  global {
    __testing = { "queries": [  {"name": "name"},
                                {"name": "myself"},
                                { "name": "channels", "args":["tags"] },
                                { "name": "discoveryChannel"},
                                { "name": "installedRIDs"},
                                {"name":"picoQuery", "args":["eci", "mod", "func", "params","_host","_path","_root_url"]},
                                {"name":"children", "args":[]}
                                ],
                  "events": [
                              { "domain": "wrangler", "name": "new_child_request",
                                "attrs": [ "name", "backgroundColor"] },
                              { "domain": "wrangler", "name": "child_deletion_request",
                              "attrs": [ "eci"] },
                              { "domain": "wrangler", "name": "new_channel_request",
                                "attrs": [ "tags", "eventPolicy", "queryPolicy", "mcpPolicy", "rawBody" ] },
                              { "domain": "wrangler", "name": "channel_update_request",
                                "attrs": [ "eci", "tags", "eventPolicy", "queryPolicy", "mcpPolicy", "rawBody" ] },
                              { "domain": "wrangler", "name": "channel_deletion_request",
                                "attrs": [ "eci" ] },
                              { "domain": "wrangler", "name": "install_ruleset_request",
                                "attrs": [ "url" ] },
                              { "domain": "wrangler", "name": "install_ruleset_request",
                                "attrs": [ "absoluteURL","rid" ] },
                              { "domain": "wrangler", "name": "uninstall_ruleset_request",
                                "attrs": [ "rid" ] },
                            ] }
                                
                                
// ********************************************************************************************
// ***                                                                                      ***
// ***                                      FUNCTIONS                                       ***
// ***                                                                                      ***
// ********************************************************************************************

  /*
       picoQuery is used to programmatically call function inside of other picos from inside a rule.
       parameters;
          eci - The eci of the pico which contains the function to be called
          mod - The ruleset ID or alias of the module
          func - The name of the function in the module
          params - The parameters to be passed to function being called
          optional parameters
          _host - The host of the pico-engine being queried.
                  Note this must include protocol (http:// or https://) being used and port number if not 80.
                  For example "http://localhost:8080", which also is the default.
          _path - The sub path of the url which does not include mod or func.
                  For example "/sky/query/", which also is the default.
          _root_url - The entire url except eci, mod, func.
                  For example, dependent on _host and _path is
                  "http://localhost:8080/sky/query/", which also is the default.
       picoQuery on success (if status code of request is 200) returns results of the called function.
       picoQuery on failure (if status code of request is not 200) returns a Map of error information which contains;
               error - general error message.
               httpStatus - status code returned from http get command.
               picoQueryError - The value of the "error key", if it exist, aof the function results.
               picoQueryErrorMsg - The value of the "error_str", if it exist, of the function results.
               picoQueryReturnValue - The function call results.
     */
     QUERY_SELF_INVALID_HTTP_MAP = {"status_code": 400, 
                                    "status_line":"HTTP/1.1 400 Pico should not query itself",
                                    "content": "{\"error\":\"Pico should not query itself\"}"};
                                    
                                    
     buildWebHook = function(eci, mod, func, _host, _path, _root_url) {
         createRootUrl = function (_host,_path){
         host = _host || meta:host;
         path = _path || "/sky/query/";
         root_url = host+path;
         root_url
       };
       root_url = _root_url || createRootUrl(_host,_path);
       root_url + eci + "/"+mod+"/" + func;
     }
     
     processHTTPResponse = function(response) {
      status = response{"status_code"};// pass along the status
       error_info = {
         "error": "sky query request was unsuccesful.",
         "httpStatus": {
             "code": status,
             "message": response{"status_line"}
         }
       };
       // clean up http return
       response_content = response{"content"}.decode();
       response_error = (response_content.typeof() == "Map" && (not response_content{"error"}.isnull())) => response_content{"error"} | 0;
       response_error_str = (response_content.typeof() == "Map" && (not response_content{"error_str"}.isnull())) => response_content{"error_str"} | 0;
       error = error_info.put({"picoQueryError": response_error,
                               "picoQueryErrorMsg": response_error_str,
                               "picoQueryReturnValue": response_content});
       is_bad_response = (response_content.isnull() || (response_content == "null") || response_error || response_error_str);
       // if HTTP status was OK & the response was not null and there were no errors...
       (status == 200 && not is_bad_response) => response_content | error.klog("error: ")
     }
     
     // Deprecated: use picoQuery. Shared for old rulesets; not discoverable.
     skyQuery = function(eci, mod, func, params,_host,_path,_root_url) { // path must start with "/"", _host must include protocol(http:// or https://)
       //.../sky/query/<eci>/<rid>/<name>?name0=value0&...&namen=valuen
       thisPico = ctx:channels.any(function(c){c{"id"}==eci})
       web_hook = buildWebHook(eci, mod, func, _host, _path, _root_url)

       response = (not thisPico) => http:get(web_hook, {}.put(params)) | QUERY_SELF_INVALID_HTTP_MAP;
       processHTTPResponse(response)
     }

/*
  picoQuery() is an improved skyQuery() that automatically queries picos on the same engine using ctx:query() to avoid
  unnecessary HTTP calls and channel policy issues (family channels can't be accessed over HTTP).

  The parameters are the same.
*/

     // this does nothing now, but it may be that we need to return error codes. 
     processQueryResponse = function(response) {
       response
     }
     
     /**
      * Query a shared function on another pico. Picos on this engine are queried
      * directly (which also works over parent/child family channels); a DID is
      * queried over DIDComm; picos on another engine (_host) over HTTP. Querying
      * one of this pico's own channels is refused. On failure, returns a map with
      * error, httpStatus, and picoQueryError.
      * @param eci String "channel on the other pico, or its DID"
      * @param mod String "ruleset id on the other pico"
      * @param func String "shared function to call"
      * @param params Map "arguments for the function"
      * @param _host String "the other pico's engine URL, if on a different engine"
      * @param _path String "path prefix on that engine (default /sky/cloud/)"
      * @param _root_url String "full query URL prefix, instead of _host and _path"
      * @returns Any "the function's result, or an error map"
      * @example "child's name" { "eci": "<child family eci>", "mod": "io.picolabs.wrangler", "func": "name" }
      * @example "another engine" { "eci": "<eci>", "mod": "<rid>", "func": "<function>", "params": {}, "_host": "https://other.example" }
      */
     /**
      * Query through a channel on this pico (policy applies). Used by view file()
      * to render components on the same channel as the browser request.
      * @param eci String "channel on this pico"
      * @param rid String "ruleset id"
      * @param name String "shared function"
      * @param params Map "query arguments"
      * @returns Any
      */
     channelQuery = function(eci, rid, name, params) {
       ctx:query(eci, rid, name, params.defaultsTo({}))
     }

     picoQuery = function(eci, mod, func, params,_host,_path,_root_url) { 
       isDid = eci.match(re#^did:#)
       thisPico = ctx:channels.any(function(c){c{"id"}==eci})
       thisHost = _host.isnull() || _host == meta:host;
       web_hook = buildWebHook(eci, mod, func, _host, _path, _root_url)
       queryArgs = params.defaultsTo({})

      response = thisPico => QUERY_SELF_INVALID_HTTP_MAP                                         |
                 isDid    => dido:picoQuery(eci, {"rid": mod, "name": func, "args": queryArgs})  |
                 thisHost => processQueryResponse(ctx:query(eci, mod, func, {}.put(queryArgs)))     |
                             processHTTPResponse(http:get(web_hook, {}.put(queryArgs)))

      response
     }


    
// ********************************************************************************************
// ***                                      Rulesets                                        ***
// ********************************************************************************************

    rulesetByRID = function(rid) {
      ctx:rulesets.filter(function(rs){rs{"rid"}==rid}).head()
    }

    /**
     * The configuration an installed ruleset was installed with, or null if it
     * isn't installed.
     * @param rid String "ruleset id"
     * @returns Map
     */
    rulesetConfig = function(rid) {
      rulesetByRID(rid){"config"}
    }

    /**
     * The meta block of an installed ruleset (name, description, shares, provides,
     * …), or null if it isn't installed.
     * @param rid String "ruleset id"
     * @returns Map
     */
    rulesetMeta = function(rid) {
      rulesetByRID(rid){["meta","krlMeta"]}
    }

    /**
     * Ids of the rulesets installed on this pico.
     * @returns Array
     */
    installedRIDs = function() {
      ctx:rulesets.map(function(rs){rs{"rid"}})
    }

    /**
     * Everything discoverable on this pico: the annotated operations and queries of
     * all installed rulesets, merged and grouped by event, with any attr type
     * conflicts between rulesets. For discovery and generated tools (MCP).
     * @returns Map "{ version, rulesets, events, queries, conflicts }"
     */
    picoSchema = function() {
      ctx:picoSchema()
    }

    /**
     * The discovery schema of one installed ruleset: its annotated operations (with
     * their select, condition, prechecks, emits, and the other rules on the same
     * event) and queries. What the Testing tab shows. Null if not installed.
     * @param rid String "ruleset id"
     * @returns Map
     * @example "one ruleset" { "rid": "io.picolabs.pds" }
     * @example "all installed" {}
     */
    rulesetSchema = function(rid = null) {
      ctx:rulesetSchema(rid)
    }

    /**
     * Compiler/schema warnings for an installed ruleset (from last flush/load).
     * @param rid String "ruleset id"
     * @returns Array
     */
    rulesetWarnings = function(rid) {
      ctx:rulesetWarnings(rid)
    }

    /**
     * The part of picoSchema() a channel allows: what a caller holding this ECI can
     * discover and use. Use the caller's own ECI for "what can I do here?", or any
     * channel to check what it would expose.
     * @param eci String "channel on this pico"
     * @returns Map
     */
    channelSchema = function(eci) {
      ctx:channelSchema(eci)
    }

    // Builds the discovery bindings() shape from a ruleset schema, for rulesets that
    // implement discovery capabilities. A KRL helper; not discoverable.
    schemaBindings = function(rid) {
      ctx:schemaBindings(rid)
    }

// ********************************************************************************************
// ***                                      Channels                                        ***
// ********************************************************************************************

    normalizeChannelTag = function(t){
      t.as("String")
        .replace(re#\s+#g, " ")
        .trim()
        .replace(re#[^a-z0-9_-]+#gi, "-")
        .replace(re#-+#g, "-")
        .replace(re#^-|-$#g, "")
        .lc()
    }

    /**
     * This pico's channels, with their tags and event and query policies. With tags,
     * only channels whose tags are exactly those (order and case don't matter).
     * Tags are normalized as when a channel is created, so "io.picolabs.foo" finds
     * a channel tagged "io-picolabs-foo".
     * @param tags String "comma-separated tags, or an array of tags"
     * @returns Array
     * @example "all" {}
     * @example "by tags" { "tags": "discovery" }
     */
    channels = function(tags){
      all_channels = ctx:channels
      req_tags = tags.typeof()=="Array" => tags | tags.as("String").split(",")
      cf_tags = tags => req_tags.map(normalizeChannelTag).sort().join(",") | null
      cf_tags.isnull() => all_channels
        | all_channels.filter(function(c){c{"tags"}.sort().join(",")==cf_tags})
    }

    deleteChannel = defaction(eci) {
      ctx:delChannel(eci)
    }

    createChannel = defaction(tags,eventPolicy,queryPolicy,mcpPolicy,rawBody){
      ctx:newChannel(
        tags=tags,
        eventPolicy=eventPolicy,
        queryPolicy=queryPolicy,
        mcpPolicy=mcpPolicy,
        rawBody=rawBody
      ) setting(channel)
      return channel
    }

    updateChannel = defaction(eci, tags, eventPolicy, queryPolicy, mcpPolicy, rawBody) {
      ctx:putChannel(
        eci=eci,
        tags=tags,
        eventPolicy=eventPolicy,
        queryPolicy=queryPolicy,
        mcpPolicy=mcpPolicy,
        rawBody=rawBody
      ) setting(channel)
      return channel
    }

// ********************************************************************************************
// ***                                      Discovery                                       ***
// ********************************************************************************************

    discoveryEventPolicy = function() {
      {
        "allow": [{ "domain": "discovery", "name": "capabilities" }],
        "deny": []
      }
    }

    discoveryQueryPolicy = function() {
      {
        "allow": [],
        "deny": [{ "rid": "*", "name": "*" }]
      }
    }

    /**
     * This pico's discovery channel, which every pico has: integrators query it to
     * learn what the pico can do.
     * @returns Map "the channel, including its id"
     */
    discoveryChannel = function() {
      channels("discovery").head()
    }

    channelForEci = function(eci) {
      ctx:channels.filter(function(c) {
        c{"id"} == eci
      }).head()
    }

    policyAllowsEvent = function(eventPolicy, domain, name) {
      eventPolicy{"deny"}.any(function(p) {
        (p{"domain"} == "*" || p{"domain"} == domain) &&
        (p{"name"} == "*" || p{"name"} == name)
      }) => false |
      eventPolicy{"allow"}.any(function(p) {
        (p{"domain"} == "*" || p{"domain"} == domain) &&
        (p{"name"} == "*" || p{"name"} == name)
      })
    }

    policyAllowsQuery = function(queryPolicy, rid, name) {
      queryPolicy{"deny"}.any(function(p) {
        (p{"rid"} == "*" || p{"rid"} == rid) &&
        (p{"name"} == "*" || p{"name"} == name)
      }) => false |
      queryPolicy{"allow"}.any(function(p) {
        (p{"rid"} == "*" || p{"rid"} == rid) &&
        (p{"name"} == "*" || p{"name"} == name)
      })
    }

    allowsEventForChannel = function(eci, domain, name) {
      channel = channelForEci(eci)
      channel.isnull() => false |
      policyAllowsEvent(channel{"eventPolicy"}, domain, name)
    }

    allowsQueryForChannel = function(eci, rid, name) {
      channel = channelForEci(eci)
      channel.isnull() => false |
      policyAllowsQuery(channel{"queryPolicy"}, rid, name)
    }

    dropTriggerBinding = function(notif, caller_eci) {
      (notif{"trigger"}.isnull() ||
        allowsEventForChannel(caller_eci, notif{"trigger"}{"domain"}, notif{"trigger"}{"name"})) =>
        notif |
        notif.delete("trigger")
    }

    dropForwardBinding = function(notif, caller_eci) {
      (notif{"forward"}.isnull() ||
        allowsEventForChannel(caller_eci, notif{"forward"}{"domain"}, notif{"forward"}{"name"})) =>
        notif |
        notif.delete("forward")
    }

    filterNotificationBindings = function(notif, caller_eci) {
      notif.isnull() => null |
      dropForwardBinding(dropTriggerBinding(notif, caller_eci), caller_eci)
    }

    filterBindingsBody = function(bindings, caller_eci, rid) {
      {
        "version": bindings{"version"},
        "queries": bindings{"queries"}.defaultsTo([]).filter(function(q) {
          allowsQueryForChannel(caller_eci, rid, q{"name"})
        }),
        "events": bindings{"events"}.defaultsTo([]).filter(function(e) {
          allowsEventForChannel(caller_eci, e{"domain"}, e{"name"})
        }),
        "notifications": filterNotificationBindings(bindings{"notifications"}, caller_eci)
      }
    }

    // Filters a bindings() map down to what caller_eci's channel policy allows. A KRL
    // helper for discovery rulesets; not discoverable.
    filterBindingsForCaller = function(bindings, caller_eci, rid) {
      caller_eci.isnull() => bindings |
      filterBindingsBody(bindings.defaultsTo({}), caller_eci, rid)
    }

// ********************************************************************************************
// ***                                      Picos                                           ***
// ********************************************************************************************

    /**
     * This pico's wrangler name, id, and the ECI it was created with.
     * @returns Map "{ name, id, eci }"
     */
    myself = function(){
      {
        "name":ent:name,
        "id":ent:id,
        "eci":ent:eci
      }
    }

    /**
     * This pico's portable did:webvh, the identity other picos and meshes use for
     * Layer 2 relationships. It survives moving the pico to another engine.
     * @returns String
     */
    myDid = function() {
      dido:myDid()
    }

    /**
     * True when this pico accepts unsolicited introduction messages (Layer 2
     * relationship requests) on its did:webvh. Change it with
     * wrangler:set_public_intro.
     * @returns Boolean
     */
    publicIntro = function() {
      dido:publicIntro()
    }

    setPublicIntro = defaction(enabled) {
      dido:setPublicIntro(enabled)
    }

    // Layer 2: create did:peer + internal Rx for a relationship bus map.
    // Called by io.picolabs.subscription; not discoverable.
    establishSubscription = function(bus) {
      dido:establishSubscription(bus)
    }

    // Alias for establishSubscription (preferred name in new rulesets).
    establishRelationship = establishSubscription

    // did:webvh of the pico that sent the current event (layer2 cross-pico delivery).
    // Only meaningful inside a rule handling that event; not discoverable.
    callerDid = function() {
      event:attr("callerDid")
    }
    
    /**
     * This pico's children, each with its family-channel ECI, name, and parent ECI.
     * @returns Array "[ { eci, name, parent_eci } ]"
     */
    children = function() {
      convert = function(eci){
        pico = {}
          .put("eci",eci)
          .put("name",ctx:query(eci,ctx:rid,"name"))
          .put("parent_eci",ctx:query(eci,ctx:rid,"parent_eci"))
        pico
      }
      wrangler_children = ctx:children
        .map(convert)
      wrangler_children
    }
    
    /**
     * The family-channel ECI of this pico's parent; null for a root pico.
     * @returns String
     */
    parent_eci = function() {
      ent:parent_eci
    }
  
    /**
     * This pico's wrangler name.
     * @returns String
     */
    name = function() {
      ent:name
    }
  
    /**
     * This pico's id.
     * @returns String
     */
    id = function() {
      meta:picoId
    }

    // OS bootstrap for a new child (shared by events and import queries).
    // The developer UI is optional (#575, docs/design/wrangler-primary.md §2):
    // the child gets it when install_ui says so, or, with install_ui omitted,
    // when this (the parent) pico has it. Wrangler goes in first: the UI uses it
    // as a module.
    engine_ui_rid = "io.picolabs.pico-engine-ui"
    bootstrapChildWithUi = defaction(uiRuleset, policyCeiling, attrs, boxAttrs) {
      every {
        ctx:newPico(
          rulesets=[
            { "url": ctx:rid_url, "config": {} },
            uiRuleset
          ],
          policyCeiling=policyCeiling
        ) setting(newEci)
        ctx:eventQuery(
          eci=newEci,
          domain="engine_ui",
          name="setup",
          rid=engine_ui_rid,
          queryName="uiECI"
        ) setting(newUiECI)
        ctx:event(
          eci=newEci,
          domain="wrangler",
          name="pico_created",
          attrs=attrs
        )
        ctx:event(
          eci=newUiECI,
          domain="engine_ui",
          name="box",
          attrs=boxAttrs
        )
      }
      return {"eci": newEci, "uiEci": newUiECI}
    }
    bootstrapChildWithoutUi = defaction(policyCeiling, attrs) {
      every {
        ctx:newPico(
          rulesets=[
            { "url": ctx:rid_url, "config": {} }
          ],
          policyCeiling=policyCeiling
        ) setting(newEci)
        ctx:event(
          eci=newEci,
          domain="wrangler",
          name="pico_created",
          attrs=attrs
        )
      }
      return {"eci": newEci}
    }
    bootstrapNewChild = defaction(name, passthroughAttrs) {
      attrs = passthroughAttrs.defaultsTo({})
      policyCeiling = attrs{"policyCeiling"}
      parentUi = ctx:rulesets
        .filter(function(r){r.get("rid")==engine_ui_rid})
        .head()
      requestedUi = attrs{"install_ui"}
      installUi = requestedUi.isnull()
        => (parentUi => true | false)
        | (requestedUi == true || requestedUi == "true")
      ridUrlParts = ctx:rid_url.split("/")
      uiRuleset = parentUi
        => { "url": parentUi.get("url"), "config": parentUi.get("config") }
        | { "url": ridUrlParts.splice(ridUrlParts.length()-1,1,engine_ui_rid+".krl").join("/"),
            "config": {} }
      parentUiEci = ctx:channels
        .filter(function(c){c["tags"].sort().join(",") == "engine,ui"})
        .map(function(c){c["id"]})
        .head()
      // no name: the child's UI shows wrangler's name (set by pico_created)
      childBoxAttrs = {
        "parentUiEci": parentUiEci
      }
      boxAttrs = attrs{"backgroundColor"}.match(re#^\#[0-9A-F]{6}$#i)
        => childBoxAttrs.put("backgroundColor", attrs{"backgroundColor"})
        | childBoxAttrs
      uiMode = installUi => "with_ui" | "without_ui"
      choose uiMode {
        with_ui => bootstrapChildWithUi(uiRuleset, policyCeiling, attrs, boxAttrs) setting(withUi)
        without_ui => bootstrapChildWithoutUi(policyCeiling, attrs) setting(withoutUi)
      }
      return withUi || withoutUi
    }
  
  }
  
// ********************************************************************************************
// ***                                                                                      ***
// ***                                      System                                          ***
// ***                                                                                      ***
// ********************************************************************************************
/* NOT USED IN 1.0.0 */
  rule systemOnLine {
    select when system online
    foreach children() setting(child)
      event:send({ "eci"   : child{"eci"},
                   "domain": "system", "type": "online",
                   "attrs" : event:attrs })  
    }
// ********************************************************************************************
// ***                                                                                      ***
// ***                                      Rulesets                                        ***
// ***                                                                                      ***
// ********************************************************************************************

  
  /**
   * Install a ruleset that lives next to another one: the URL is built by
   * replacing the last part of absoluteURL with <rid>.krl (pass meta:rulesetURI to
   * install a sibling of the calling ruleset). Continues as an install by url.
   * @attr absoluteURL String "URL of a ruleset in the same directory"
   * @attr rid String "id of the ruleset to install"
   * @attr config Map optional "configuration for the installed ruleset"
   * @example "sibling of this ruleset" { "absoluteURL": "<meta:rulesetURI>", "rid": "<rid>" }
   */
  rule install_ruleset_relatively {
    select when wrangler install_ruleset_request
      absoluteURL re#(.+)#   // required
      rid re#(.+)#           // required
      setting(absoluteURL,rid)
    pre {
      parts = absoluteURL.split("/")
      url = parts.splice(parts.length()-1,1,rid+".krl").join("/")
    }
    fired {
      raise wrangler event "install_ruleset_request" attributes
        event:attrs
          .delete("absoluteURL") // so this rule won't select again!
          .put({"url":url})
    }
  }

  /**
   * Install (or reinstall) a ruleset from a URL on this pico. The URL is fetched
   * and compiled first, so this also picks up a new version. Raises
   * wrangler:ruleset_installed with the installed rid only when that rid was
   * not already on this pico. A flush reinstalls the source and does not
   * raise it.
   * @attr url String "URL of the .krl file"
   * @attr config Map optional "configuration for the installed ruleset"
   * @example "from a URL" { "url": "https://example.com/krl/<rid>.krl" }
   * @example "with config" { "url": "https://example.com/krl/<rid>.krl", "config": { "<key>": "<value>" } }
   */
  rule install_ruleset_absolutely {
    select when wrangler install_ruleset_request
      url re#(.+)#           // required
      setting(url)
    pre {
      config = event:attr("config") || {}
      validation = ctx:validate(url)
      ok = validation{"ok"}
      validate_errors = validation{"errors"}
      validate_warnings = validation{"warnings"}
      validate_rid = validation{"rid"}
      already_installed = ctx:rulesets.filter(function(rs) {
        rs{"rid"} == validate_rid
      }).length() > 0
    }
    if ok then every {
      ctx:flush(url=url)
      ctx:install(url=url, config=config) setting(rid)
    }
    fired {
      raise wrangler event "ruleset_installed" attributes
        event:attrs.put({"rids": [rid]})
        if not already_installed
    }
    else {
      raise wrangler event "ruleset_install_failed" attributes
        {"url": url, "rid": validate_rid, "errors": validate_errors, "warnings": validate_warnings}
    }
  }

  /**
   * Uninstall a ruleset from this pico. Refused if another installed ruleset uses
   * it as a module. Raises wrangler:ruleset_uninstalled.
   * @attr rid String "ruleset id"
   * @example "by rid" { "rid": "<rid>" }
   */
  rule uninstall_one_ruleset {
    select when wrangler uninstall_ruleset_request
      rid re#(.+)# setting(rid)
    ctx:uninstall(rid)
    fired {
      raise wrangler event "ruleset_uninstalled" attributes event:attrs
    }
  }

  /**
   * Re-fetch and recompile every ruleset installed on this pico, so each picks up
   * its latest source. Raises wrangler:rulesets_flushed when done.
   */
  rule flush_all_rulesets {
    select when wrangler rulesets_need_flushing
    foreach ctx:rulesets setting(rs)
      ctx:flush(rs{"url"})
      fired {
        raise wrangler event "rulesets_flushed" on final
      }
  }

// ********************************************************************************************
// ***                                      Channels                                        ***
// ********************************************************************************************

  /**
   * Create a channel on this pico. Raises wrangler:channel_created with the new
   * channel (including its id).
   * @attr tags Array "tags for the channel, e.g. [\"myapp\", \"webhook\"]"
   * @attr eventPolicy Map "{ allow: [ { domain, name } ], deny: [ … ] }"
   * @attr queryPolicy Map "{ allow: [ { rid, name } ], deny: [ … ] }"
   * @attr mcpPolicy Map "optional { allow: [ { surface } ], deny: [ … ] }. surface is channel, mesh, or *. Absent denies MCP."
   * @attr rawBody Boolean "optional. true keeps the raw HTTP body for event:raw_body(). Absent does not."
   * @example "webhook" { "tags": ["<app>", "webhook"], "eventPolicy": { "allow": [ { "domain": "<app>", "name": "*" } ], "deny": [] }, "queryPolicy": { "allow": [], "deny": [] }, "rawBody": true }
   */
  rule createChannel {
    select when wrangler new_channel_request
    pre {
      tags = event:attrs{"tags"}
      eventPolicy = event:attrs{"eventPolicy"}
      queryPolicy = event:attrs{"queryPolicy"}
      mcpPolicy = event:attrs{"mcpPolicy"}
      rawBody = event:attrs{"rawBody"}
    }
    if tags && eventPolicy && queryPolicy then
      createChannel(tags,eventPolicy,queryPolicy,mcpPolicy,rawBody) setting(channel)
    fired {
      raise wrangler event "channel_created"
        attributes event:attrs.put({"channel":channel})
    }
  }

  /**
   * Delete a channel on this pico. Raises wrangler:channel_deleted.
   * @attr eci String "the channel to delete"
   */
  rule deleteChannel {
    select when wrangler channel_deletion_request
      eci re#^(.+)$# // required
      setting(eci)
    deleteChannel(eci)
    fired {
      raise wrangler event "channel_deleted" attributes event:attrs
    }
  }

  /**
   * Replace a channel's tags and policies. Raises wrangler:channel_updated with the
   * updated channel.
   * @attr eci String "the channel to update"
   * @attr tags Array "new tags"
   * @attr eventPolicy Map "new event policy"
   * @attr queryPolicy Map "new query policy"
   * @attr mcpPolicy Map "optional { allow: [ { surface } ], deny: [ … ] }. Omit to leave MCP exposure unchanged."
   * @attr rawBody Boolean "optional. true or false. Omit to leave the raw-body setting unchanged."
   */
  rule updateChannel {
    select when wrangler channel_update_request
    pre {
      eci = event:attrs{"eci"}
      tags = event:attrs{"tags"}
      eventPolicy = event:attrs{"eventPolicy"}
      queryPolicy = event:attrs{"queryPolicy"}
      mcpPolicy = event:attrs{"mcpPolicy"}
      rawBody = event:attrs{"rawBody"}
    }
    if eci && tags && eventPolicy && queryPolicy then
      updateChannel(eci, tags, eventPolicy, queryPolicy, mcpPolicy, rawBody) setting(channel)
    fired {
      raise wrangler event "channel_updated"
        attributes event:attrs.put({"channel": channel})
    }
  }

// ********************************************************************************************
// ***                                      Picos                                           ***
// ********************************************************************************************
  //-------------------- Picos initializing  ----------------------

  /**
   * Create a child pico with wrangler, PDS, and relationships installed. Raises
   * wrangler:new_child_created here with the child's family-channel eci, and uiEci when
   * the child has the developer UI.
   * Other attrs are passed to the child, and come back to this pico in
   * wrangler:child_initialized once the child is set up (Manifold uses this, e.g.
   * event_name, to tell its creations apart).
   * @attr name String optional "name for the child; a random word if omitted or empty"
   * @attr backgroundColor String optional "developer UI color, e.g. #87cefa"
   * @attr install_ui Boolean optional "install the developer UI in the child; omitted, the child gets it when this pico has it"
   * @attr policyCeiling Map optional "max channel policy for the child pico; must not exceed parent ceiling"
   * @example "named" { "name": "<name>" }
   * @example "with color" { "name": "<name>", "backgroundColor": "#ffb347" }
   * @example "without the developer UI" { "name": "<name>", "install_ui": false }
   */
  rule createChild {
    select when wrangler new_child_request
      backgroundColor re#.*#  // optional (layout rule assigns palette color)
    pre {
      // name is optional: a random word if missing or empty (#526)
      child_name = event:attrs{"name"} || random:word()
      child_attrs = event:attrs.put("name", child_name)
    }
    every {
      bootstrapNewChild(child_name, child_attrs) setting(boot)
    }
    fired {
      raise wrangler event "new_child_created"
        attributes child_attrs.put(boot)
    }
  }

//
// NOTE: the next two rules run in a newly created child pico
//
  rule initialize_child_after_creation {
    select when wrangler pico_created
    pre {
      sibling_ruleset_url = function(rid){
        parts = ctx:rid_url.split("/")
        parts.splice(parts.length()-1,1,rid+".krl").join("/")
      }
      subs_url = sibling_ruleset_url("io.picolabs.subscription")
      pds_url = sibling_ruleset_url("io.picolabs.pds")
    }
    fired {
      raise wrangler event "install_ruleset_request"
        attributes {"url": pds_url}
      raise wrangler event "install_ruleset_request"
        attributes {"url": subs_url}
      ent:parent_eci := ctx:parent
      ent:name := event:attr("name")
      ent:id := ctx:picoId
      ent:eci := event:eci
      raise wrangler event "pico_initialized"
        attributes event:attrs.put("eci",event:eci)
      // wrangler's own setup (identity guard, discovery channel, DIDComm routes);
      // the engine raises it for the root (provisionRoot), see docs/design/wrangler-primary.md
      raise wrangler event "pico_setup"
    }
  }

  rule finish_child_initialization {
    select when wrangler pico_initialized
      event:send({ "eci"   : ent:parent_eci,
                   "domain": "wrangler", "type": "child_initialized",
                   "attrs" : event:attrs })
  }

  rule note_subtree_import {
    select when wrangler pico_imported
    fired {
      ent:last_subtree_import := event:attrs
      raise wrangler event "subtree_imported"
        attributes event:attrs
    }
  }
  
  // this pico is the primary pico

  rule pico_root_created {
    select when wrangler pico_setup
    if ent:id.isnull() && ent:parent_eci.isnull() then noop()
    fired {
      ent:id := ctx:picoId
      ent:eci := channels("system,self").head(){"id"}
      ent:name := "Pico"
    }
  }
    
  /**
   * Change this pico's wrangler name (what name() and myself() return).
   * @attr name String "new name"
   */
  rule take_note_of_name_change {
    select when wrangler name_changed
      name re#(.+)# // required
      setting(name)
    fired {
      ent:name := name
    }
  }
  
  //-------------------- PARENT PERSPECTIVE  ----------------------
  /**
   * Delete a child pico and all of its descendants. First the child and each of
   * its descendants cancel their relationships, notifying the other picos (see
   * wrangler:prepare_for_deletion). Raises wrangler:child_deleted.
   * @attr eci String "the child's family-channel ECI (from children())"
   * @example "by eci" { "eci": "<child family eci>" }
   */
  rule deleteOneChild {
    select when wrangler child_deletion_request
      eci re#^(.+)$# setting(eci)
    every {
      ctx:eventQuery(
        eci=eci,
        domain="wrangler",
        name="prepare_for_deletion",
        rid=meta:rid,
        queryName="name"
      )
      ctx:delPico(eci)
    }
    fired {
      raise wrangler event "child_deleted"
        attributes event:attrs
    }
  }

    //-------------------- PICO BEING DELETED  ----------------------

  // Sent by the parent (deleteOneChild) before it deletes this pico. Each child
  // prepares first; the parent waits for it, so the whole subtree is done
  // before this pico's own event finishes.
  rule prepare_children_for_deletion {
    select when wrangler prepare_for_deletion
    foreach ctx:children setting(childEci)
    ctx:eventQuery(
      eci=childEci,
      domain="wrangler",
      name="prepare_for_deletion",
      rid=meta:rid,
      queryName="name"
    )
  }

  // Cancel this pico's relationships (io.picolabs.subscription), notifying the
  // other picos. Harmless when that ruleset isn't installed.
  rule prepare_for_deletion {
    select when wrangler prepare_for_deletion
    always {
      raise wrangler event "cleanup_relationships"
        attributes event:attrs
    }
  }

    //-------------------- CHILD PERSPECTIVE  ----------------------

  rule child_initiates_deletion {
    select when wrangler ready_for_deletion
    pre {
      my_eci = channels("system,child").head().get("id")
    }
    if my_eci then
      event:send({"eci":ent:parent_eci,
        "domain":"wrangler", "type":"child_deletion_request",
        "attrs":{"eci":my_eci}})
  }

  rule ensure_discovery_channel_on_setup {
    select when wrangler pico_setup
    pre {
      existing = discoveryChannel()
    }
    if existing.isnull() then
      createChannel(["discovery"], discoveryEventPolicy(), discoveryQueryPolicy())
  }

  rule ensure_discovery_channel_on_initialized {
    select when wrangler pico_initialized
    pre {
      existing = discoveryChannel()
    }
    if existing.isnull() then
      createChannel(["discovery"], discoveryEventPolicy(), discoveryQueryPolicy())
  }

  rule ensure_discovery_channel_on_wrangler_installed {
    select when wrangler ruleset_installed where event:attr("rids") >< ctx:rid
    pre {
      existing = discoveryChannel()
    }
    if existing.isnull() then
      createChannel(["discovery"], discoveryEventPolicy(), discoveryQueryPolicy())
  }

  rule ensure_discovery_channel_on_engine_started {
    select when engine started
    pre {
      existing = discoveryChannel()
    }
    if existing.isnull() then
      createChannel(["discovery"], discoveryEventPolicy(), discoveryQueryPolicy())
  }

  rule schema_updated_on_ruleset_set {
    select when engine ruleset_set_changed
    always {
      raise wrangler event "schema_updated" attributes event:attrs
    }
  }

  /**
   * Turn on or off accepting unsolicited introduction messages (Layer 2
   * relationship requests) on this pico's did:webvh. See publicIntro().
   * @attr enabled Boolean "true to accept introductions"
   * @example "accept" { "enabled": true }
   * @example "refuse" { "enabled": false }
   */
  rule wrangler_set_public_intro {
    select when wrangler set_public_intro
    setPublicIntro(event:attr("enabled"))
  }

  // ---- DIDComm ingress (folded from io.picolabs.did-o, Layer 2) ----

  rule didcomm_init_routes_on_setup {
    select when wrangler pico_setup
    pre {
      ping = dido:addRoute("https://didcomm.org/trust_ping/2.0/ping", "dido", "receive_trust_ping")
      ping_response = dido:addRoute("https://didcomm.org/trust_ping/2.0/ping_response", "dido", "receive_trust_ping_response")
    }
  }

  rule didcomm_route_message {
    select when dido didcomm_message
    pre {
      response = dido:route(event:attrs.delete("_headers"))
    }
    if response then send_directive("response", {}.put(response))
  }

}//end ruleset
