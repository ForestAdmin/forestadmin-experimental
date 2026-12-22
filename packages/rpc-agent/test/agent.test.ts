/* eslint-disable max-classes-per-file */
import type { AgentOptions } from '@forestadmin/agent';

import {
  BaseCollection,
  BaseDataSource,
  Caller,
  DataSource,
  Filter,
} from '@forestadmin/datasource-toolkit';

import RpcAgent from '../src/agent';

class AccountCollection extends BaseCollection {
  constructor(name: string, dataSource: DataSource) {
    super(name, dataSource);
    this.addField('id', {
      type: 'Column',
      columnType: 'Number',
      isPrimaryKey: true,
      filterOperators: new Set(['Equal', 'In']),
    });
    this.addField('status', { type: 'Column', columnType: 'String' });
  }

  override async create(_: Caller, records: Record<string, unknown>[]) {
    return records.map(record => ({ id: 1, ...record }));
  }

  override async list() {
    return [{ id: 1, status: 'active' }];
  }

  override async update() {
    // Writes are only observed through the audit store.
  }

  override async delete() {
    // Writes are only observed through the audit store.
  }

  override async aggregate() {
    return [];
  }
}

function createAgent(): RpcAgent {
  return Object.create(RpcAgent.prototype) as RpcAgent;
}

function buildCollectionFixture(actionSchema: Record<string, unknown>) {
  return {
    name: 'Files',
    schema: {
      fields: {},
      actions: { download: actionSchema },
      aggregationCapabilities: {
        supportedDateOperations: new Set<string>(),
        supportGroups: false,
      },
      countable: false,
      searchable: false,
      charts: [],
      segments: [],
    },
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  } as any;
}

function buildColumn(operators: string[] = ['Equal']) {
  return { type: 'Column', filterOperators: new Set(operators) };
}

function buildRelation(foreignCollection: string) {
  return { type: 'ManyToOne', foreignCollection, foreignKey: `${foreignCollection}Id` };
}

function buildSchemaCollection(name: string, fields: Record<string, unknown>) {
  return {
    name,
    schema: {
      fields,
      actions: {},
      aggregationCapabilities: {
        supportedDateOperations: new Set<string>(),
        supportGroups: false,
      },
      countable: false,
      searchable: false,
      charts: [],
      segments: [],
    },
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  } as any;
}

describe('RpcAgent.buildCollection', () => {
  it('serialises generateFile as is_generate_file so Ruby main agents read it natively', () => {
    const agent = createAgent();
    const collection = buildCollectionFixture({
      scope: 'Single',
      generateFile: true,
      description: 'export',
    });

    const built = agent.buildCollection(collection, {}) as { actions: Record<string, unknown> };
    const action = built.actions.download as Record<string, unknown>;

    expect(action).toEqual({
      scope: 'Single',
      is_generate_file: true,
      description: 'export',
    });
  });
});

describe('RpcAgent.buildSchema', () => {
  function createAgentWithRpcCollections(rpcCollections: string[]): RpcAgent {
    const agent = createAgent();
    (agent as unknown as { rpcCollections: string[] }).rpcCollections = rpcCollections;

    return agent;
  }

  function buildDataSource(collections: unknown[]) {
    return {
      collections,
      schema: { charts: [] },
      nativeQueryConnections: {},
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any;
  }

  // Non-regression: a NON-RPC collection holding a relation toward an RPC collection
  // must be exposed in `rpc_relations`. The cross relation used to be computed in
  // buildCollection then dropped because the registration lived inside the RPC branch only.
  it('exposes cross relations from a non-RPC collection pointing to an RPC collection', () => {
    const agent = createAgentWithRpcCollections(['Books']);

    // Authors is a main (non-RPC) collection referencing the RPC collection Books.
    const authors = buildSchemaCollection('Authors', {
      id: buildColumn(),
      myBook: buildRelation('Books'),
    });
    const books = buildSchemaCollection('Books', { id: buildColumn() });

    const schema = agent.buildSchema(buildDataSource([authors, books]));

    expect(schema.rpc_relations.Authors).toBeDefined();
    expect(schema.rpc_relations.Authors.myBook).toMatchObject({
      type: 'ManyToOne',
      foreign_collection: 'Books',
    });

    // The cross relation is stripped from the exposed collection fields.
    const exposedAuthors = schema.collections.find(c => c.name === 'Authors');
    expect(exposedAuthors.fields).toHaveProperty('id');
    expect(exposedAuthors.fields).not.toHaveProperty('myBook');
  });

  it('keeps exposing relations from an RPC collection toward non-RPC collections', () => {
    const agent = createAgentWithRpcCollections(['Books']);

    const books = buildSchemaCollection('Books', {
      id: buildColumn(),
      author: buildRelation('Authors'),
    });
    const authors = buildSchemaCollection('Authors', { id: buildColumn() });

    const schema = agent.buildSchema(buildDataSource([books, authors]));

    expect(schema.rpc_relations.Books).toBeDefined();
    expect(schema.rpc_relations.Books.author).toMatchObject({
      type: 'ManyToOne',
      foreign_collection: 'Authors',
    });
    // The RPC collection itself is not added to the exposed `collections` array.
    expect(schema.collections.find(c => c.name === 'Books')).toBeUndefined();
  });

  it('omits collections without cross relations from rpc_relations', () => {
    const agent = createAgentWithRpcCollections(['Books']);

    const books = buildSchemaCollection('Books', { id: buildColumn() });
    const authors = buildSchemaCollection('Authors', { id: buildColumn() });

    const schema = agent.buildSchema(buildDataSource([books, authors]));

    expect(schema.rpc_relations).toEqual({});
  });
});

describe('RpcAgent audit trail', () => {
  class TestRpcAgent extends RpcAgent {
    dataSource: DataSource;

    override getRoutes(dataSource: DataSource) {
      this.dataSource = dataSource;

      return [];
    }

    override async sendSchema() {
      // Nothing to write on disk.
    }
  }

  const setup = async ({ init = jest.fn(), redact = undefined, renameStatus = false } = {}) => {
    const store = {
      init,
      insertPendingBatch: jest.fn(async (entries: unknown[]) => entries.map((_, index) => index)),
      confirm: jest.fn(),
    };
    const logger = jest.fn();
    const agent = new TestRpcAgent({
      authSecret: 'not_so_random_auth_secret',
      envSecret: '61a31971206f285c3e8eb8f3ee420175eb004bfa9fa24846dde6d5dd438e3991',
      isProduction: false,
      logger,
      auditTrail: { connectionString: 'sqlite::memory:', redact },
      forestAdminClient: {
        subscribeToServerEvents: jest.fn(),
        onRefreshCustomizations: jest.fn(),
        modelCustomizationService: { getConfiguration: jest.fn() },
      },
    } as unknown as AgentOptions);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    Object.assign((agent as any).options.auditTrail, { store });

    agent.addDataSource(async () => {
      const dataSource = new BaseDataSource();
      dataSource.addCollection(new AccountCollection('accounts', dataSource));

      return dataSource;
    });
    agent.customizeCollection('accounts', accounts => {
      if (renameStatus) accounts.renameField('status', 'state');
      accounts.addAction('Suspend', {
        scope: 'Global',
        execute: async context =>
          context.auditTrail.record({
            collection: 'accounts',
            recordId: 1,
            before: { status: 'active' },
            after: { status: 'suspended' },
          }),
      });
    });
    await agent.start();

    return { accounts: agent.dataSource.getCollection('accounts'), logger, store };
  };

  const caller = { id: 1, requestId: 'r1', timezone: 'Europe/Paris' } as unknown as Caller;

  it('stores the change a smart action declares', async () => {
    const { accounts, store } = await setup();

    await accounts.execute(caller, 'Suspend', {}, new Filter({}));

    expect(store.insertPendingBatch).toHaveBeenCalledTimes(1);
    expect(store.insertPendingBatch).toHaveBeenCalledWith([
      expect.objectContaining({
        collection: 'accounts',
        recordId: '1',
        correlationKey: 'r1',
        previousValues: { status: 'active' },
        newValues: { status: 'suspended' },
      }),
    ]);
  });

  it('redacts and stores a renamed field under its name before the rename', async () => {
    const { accounts, store } = await setup({
      redact: { accounts: ['status'] },
      renameStatus: true,
    });

    await accounts.execute(caller, 'Suspend', {}, new Filter({}));

    expect(store.insertPendingBatch).toHaveBeenCalledWith([
      expect.objectContaining({
        previousValues: { status: '[redacted]' },
        newValues: { status: '[redacted]' },
      }),
    ]);
  });

  it('does not store the creates, updates and deletes, and says so at startup', async () => {
    const { accounts, logger, store } = await setup();

    await accounts.create(caller, [{ status: 'active' }]);
    await accounts.update(caller, new Filter({}), { status: 'closed' });
    await accounts.delete(caller, new Filter({}));

    expect(store.insertPendingBatch).not.toHaveBeenCalled();
    expect(logger).toHaveBeenCalledWith(
      'Info',
      expect.stringContaining('including the writes made by its own smart actions'),
    );
    expect(logger).toHaveBeenCalledWith(
      'Info',
      expect.stringContaining('Set auditTrail on the gateway'),
    );
  });

  it('fails to start when the store can not be prepared', async () => {
    const init = jest.fn().mockRejectedValue(new Error('database is down'));

    await expect(setup({ init })).rejects.toThrow('database is down');
  });
});
