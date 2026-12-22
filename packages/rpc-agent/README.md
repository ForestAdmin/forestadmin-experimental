The RPC agent is created to split your data into microservice, combined with a real agent and a RPC data source,
you wil be able to acces all your collection as this is a normal agent.

# Installation

- install the package `@forestadmin-experimental/rpc-agent`.
- give options like a real agent.

```javascript
const { createRpcAgent } = require('@forestadmin-experimental/rpc-agent');

const agent = createRpcAgent({
  authSecret: process.env.FOREST_AUTH_SECRET,
  isProduction: process.env.NODE_ENV === 'production',
  loggerLevel: 'Info',
});
// use the agent like a real one.
```

# Deal with nested RPC data source and relationship

Be cautious when using an RPC data source within an RPC agent. Since an RPC agent behaves similarly to a real one, a schema is created and utilized by the RPC data source. Therefore, all collections added to it should be within this schema, which can potentially cause duplication issues.

Unlike `removeCollection`, the `markCollectionsAsRpc` function removes the collection from the schema but retains the defined relationships. If you declare relationships on a collection marked as RPC, you should use [the provided plugin](../datasource-rpc/README.md#deal-with-rpc-relationship) on the gateway to perform the reconciliation.

## Examples

Given this structure:

- One RPC agent used to manage Users.
- One RPC agent used to manage Groups.
- One RPC agent used to manage Projects.
- One agent used as a gateway.

### Case 1 declaring relationship inside the gateway

Declare your relation as usual, like below:

```javascript
gateway
  .createRpcDataSource(/*from the user RPC agent*/)
  .createRpcDataSource(/*from the project RPC agent*/)
  .createRpcDataSource(/*from the group RPC agent*/)
  .customizeCollection('user', collection => {
    collection.addManyToOneRelation('group', 'group', {
      foreignKey: 'group_id',
    });
  })
  .customizeCollection('project', collection => {
    collection.addManyToOneRelation('group', 'group', {
      foreignKey: 'group_id',
    });
  })
  .customizeCollection('group', collection => {
    collection
      .addOneToManyRelation('users', 'user', {
        originKey: 'group_id',
      })
      .addOneToManyRelation('projects', 'project', {
        originKey: 'group_id',
      });
  });
```

### Case 2 using RPC datasource inside RPC agent

You should combine the data sources before using them on the gateway. In this example, you only use the group agent in the user agent, not in multiple places. Therefore, there is no need to use `markCollectionsAsRpc`, as shown below:

```javascript
/* define user agent and use group agent as a RPC data source
* define some relationship between both data source
*/
userAgent
  .createcreateSqlDataSource(...)
  .createRpcDataSource(/*from the group RPC agent*/)
  .customizeCollection('user', collection => {
    collection.addManyToOneRelation('group', 'group', {
      foreignKey: 'group_id',
    });
  })
  .customizeCollection('group', collection => {
    collection.addOneToManyRelation('users', 'user', {
      originKey: 'group_id',
    });
  });

/* define the gateway and use agragated agent
* all collection and relationship defined in the user agent will be import as a datasource
*/
gateway
  .createRpcDataSource(/*from the user RPC agent*/)
  .createRpcDataSource(/*from the project RPC agent*/)
```

### Case 2 declaring relationship between RPC datasource on a RPC agent

If you have complex datasource relationship and usage, see how to use `markCollectionsAsRpc` and the `reconciliateRpc` plugin below.

```javascript
/* define user agent and use group agent as a RPC data source
* define some relationship between both data source
*/
userAgent
  .createcreateSqlDataSource(...)
  .createRpcDataSource(/*from the group RPC agent*/)
  .customizeCollection('user', collection => {
    collection.addManyToOneRelation('group', 'group', {
      foreignKey: 'group_id',
    });
  })
  .customizeCollection('group', collection => {
    collection.addOneToManyRelation('users', 'user', {
      originKey: 'group_id',
    });
  })
  .markCollectionsAsRpc('group');

/* define project agent and use group agent as a RPC data source
* define some relationship between both data source
*/
projectAgent
  .createcreateSqlDataSource(...)
  .createRpcDataSource(/*from the group RPC agent*/)
  .customizeCollection('project', collection => {
    collection.addManyToOneRelation('group', 'group', {
      foreignKey: 'group_id',
    });
  })
  .customizeCollection('group', collection => {
    collection.addOneToManyRelation('projects', 'project', {
      originKey: 'group_id',
    });
  })
  .markCollectionsAsRpc('group');

// define the gateway
gateway
  .createRpcDataSource(/*from the user RPC agent*/)
  .createRpcDataSource(/*from the project RPC agent*/)
  .createRpcDataSource(/*from the group RPC agent*/)
  .use(reconciliateRpc);
```

# Audit trail

The gateway audits the creations, updates and deletions it sends to the RPC agent, so `auditTrail` must be set on the gateway: the RPC agent does not audit them, even with its own `auditTrail` option. Set the `auditTrail` option on the RPC agent too when its smart actions call `context.auditTrail.record()`:

- `connectionString`, `schema` and `tableName` must be the same as on the gateway, as the History tab only reads the gateway's audit table.
- `redact` is not inherited from the gateway: set it on the RPC agent too. The names it takes depend on the collection given to `record()`:
  - when the RPC agent has a collection of that name, use its field names before the renames made on the RPC agent.
  - when only the gateway knows that name, because it renames the collection, use that name with the field names exactly as given to `record()`.
- `critical` has no effect on the RPC agent: set it on the gateway.
- Creations, updates and deletions made by the RPC agent's own smart actions through `context.collection` are not audited: declare them with `context.auditTrail.record()`.
- `context.auditTrail.record()` must be given the collection names known by the gateway. Entries are stored under the same field names as `redact` takes above, never under those given by a rename on the gateway.

# Deal with disableSearch customization

To make `disableSearch` customization work on the gateway, you should use [the provided plugin](../datasource-rpc/README.md#deal-with-disablesearch-on-rpc-collections)

## Examples

```javascript

/* define project agent and disable the search behavior on the collection
*/
projectAgent
  .createcreateSqlDataSource(...)
  .customizeCollection('project', collection => {
    collecion.disableSearch();
  });

// define the gateway
gateway
  .createRpcDataSource(/*from the project RPC agent*/)
  .use(reconciliateRpc);
```
