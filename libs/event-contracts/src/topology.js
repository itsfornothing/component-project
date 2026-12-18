// Define all consumer queues and DLQs with their bindings
const TOPOLOGY = {
  exchanges: [
    {
      name: 'civiclink.events',
      type: 'topic',
      durable: true,
    },
    {
      name: 'civiclink.dlx',
      type: 'direct',
      durable: true,
    },
  ],
  queues: [
    // Workflow service consumers
    {
      name: 'workflow-service.report.submitted',
      durable: true,
      deadLetterExchange: 'civiclink.dlx',
      deadLetterRoutingKey: 'workflow-service.dlq',
      bindings: [{ exchange: 'civiclink.events', pattern: 'report.submitted' }],
    },
    {
      name: 'workflow-service.user.registered',
      durable: true,
      deadLetterExchange: 'civiclink.dlx',
      deadLetterRoutingKey: 'workflow-service.dlq',
      bindings: [{ exchange: 'civiclink.events', pattern: 'user.registered' }],
    },
    {
      name: 'workflow-service.user.updated',
      durable: true,
      deadLetterExchange: 'civiclink.dlx',
      deadLetterRoutingKey: 'workflow-service.dlq',
      bindings: [{ exchange: 'civiclink.events', pattern: 'user.updated' }],
    },
    // Notification service consumers
    {
      name: 'notification-service.report.submitted',
      durable: true,
      deadLetterExchange: 'civiclink.dlx',
      deadLetterRoutingKey: 'notification-service.dlq',
      bindings: [{ exchange: 'civiclink.events', pattern: 'report.submitted' }],
    },
    {
      name: 'notification-service.report.assigned',
      durable: true,
      deadLetterExchange: 'civiclink.dlx',
      deadLetterRoutingKey: 'notification-service.dlq',
      bindings: [{ exchange: 'civiclink.events', pattern: 'report.assigned' }],
    },
    {
      name: 'notification-service.report.status_changed',
      durable: true,
      deadLetterExchange: 'civiclink.dlx',
      deadLetterRoutingKey: 'notification-service.dlq',
      bindings: [{ exchange: 'civiclink.events', pattern: 'report.status_changed' }],
    },
    {
      name: 'notification-service.user.registered',
      durable: true,
      deadLetterExchange: 'civiclink.dlx',
      deadLetterRoutingKey: 'notification-service.dlq',
      bindings: [{ exchange: 'civiclink.events', pattern: 'user.registered' }],
    },
    {
      name: 'notification-service.user.updated',
      durable: true,
      deadLetterExchange: 'civiclink.dlx',
      deadLetterRoutingKey: 'notification-service.dlq',
      bindings: [{ exchange: 'civiclink.events', pattern: 'user.updated' }],
    },
    // Analytics service consumers
    {
      name: 'analytics-service.report.submitted',
      durable: true,
      deadLetterExchange: 'civiclink.dlx',
      deadLetterRoutingKey: 'analytics-service.dlq',
      bindings: [{ exchange: 'civiclink.events', pattern: 'report.submitted' }],
    },
    {
      name: 'analytics-service.report.assigned',
      durable: true,
      deadLetterExchange: 'civiclink.dlx',
      deadLetterRoutingKey: 'analytics-service.dlq',
      bindings: [{ exchange: 'civiclink.events', pattern: 'report.assigned' }],
    },
    {
      name: 'analytics-service.report.status_changed',
      durable: true,
      deadLetterExchange: 'civiclink.dlx',
      deadLetterRoutingKey: 'analytics-service.dlq',
      bindings: [{ exchange: 'civiclink.events', pattern: 'report.status_changed' }],
    },
    // Geo service consumers
    {
      name: 'geo-service.report.submitted',
      durable: true,
      deadLetterExchange: 'civiclink.dlx',
      deadLetterRoutingKey: 'geo-service.dlq',
      bindings: [{ exchange: 'civiclink.events', pattern: 'report.submitted' }],
    },
    {
      name: 'geo-service.report.status_changed',
      durable: true,
      deadLetterExchange: 'civiclink.dlx',
      deadLetterRoutingKey: 'geo-service.dlq',
      bindings: [{ exchange: 'civiclink.events', pattern: 'report.status_changed' }],
    },
    // Issue service consumers
    {
      name: 'issue-service.report.assigned',
      durable: true,
      deadLetterExchange: 'civiclink.dlx',
      deadLetterRoutingKey: 'issue-service.dlq',
      bindings: [{ exchange: 'civiclink.events', pattern: 'report.assigned' }],
    },
    {
      name: 'issue-service.report.status_changed',
      durable: true,
      deadLetterExchange: 'civiclink.dlx',
      deadLetterRoutingKey: 'issue-service.dlq',
      bindings: [{ exchange: 'civiclink.events', pattern: 'report.status_changed' }],
    },
    // DLQs (5 total, one per service)
    {
      name: 'workflow-service.dlq',
      durable: true,
      bindings: [{ exchange: 'civiclink.dlx', pattern: 'workflow-service.dlq' }],
    },
    {
      name: 'notification-service.dlq',
      durable: true,
      bindings: [{ exchange: 'civiclink.dlx', pattern: 'notification-service.dlq' }],
    },
    {
      name: 'analytics-service.dlq',
      durable: true,
      bindings: [{ exchange: 'civiclink.dlx', pattern: 'analytics-service.dlq' }],
    },
    {
      name: 'geo-service.dlq',
      durable: true,
      bindings: [{ exchange: 'civiclink.dlx', pattern: 'geo-service.dlq' }],
    },
    {
      name: 'issue-service.dlq',
      durable: true,
      bindings: [{ exchange: 'civiclink.dlx', pattern: 'issue-service.dlq' }],
    },
  ],
};

module.exports = { TOPOLOGY };

// Generate RabbitMQ definitions.json when run directly
if (require.main === module) {
  const definitions = {
    rabbit_version: '3.13.0',
    rabbitmq_version: '3.13.0',
    users: [],
    vhosts: [{ name: '/' }],
    permissions: [],
    parameters: [],
    global_parameters: [],
    policies: [],
    exchanges: TOPOLOGY.exchanges.map((ex) => ({
      name: ex.name,
      vhost: '/',
      type: ex.type,
      durable: ex.durable,
      auto_delete: false,
      internal: false,
      arguments: {},
    })),
    queues: TOPOLOGY.queues.map((q) => ({
      name: q.name,
      vhost: '/',
      durable: q.durable,
      auto_delete: false,
      arguments: q.deadLetterExchange
        ? {
            'x-dead-letter-exchange': q.deadLetterExchange,
            'x-dead-letter-routing-key': q.deadLetterRoutingKey,
          }
        : {},
    })),
    bindings: TOPOLOGY.queues.flatMap((q) =>
      q.bindings.map((b) => ({
        source: b.exchange,
        vhost: '/',
        destination: q.name,
        destination_type: 'queue',
        routing_key: b.pattern,
        arguments: {},
      }))
    ),
  };

  console.log(JSON.stringify(definitions, null, 2));
}
