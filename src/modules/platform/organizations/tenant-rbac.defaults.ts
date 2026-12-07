export const permissions = [
  {
    "key": "dashboard.view",
    "description": "dashboard view"
  },
  {
    "key": "users.view",
    "description": "users view"
  },
  {
    "key": "users.create",
    "description": "users create"
  },
  {
    "key": "users.update",
    "description": "users update"
  },
  {
    "key": "users.suspend",
    "description": "users suspend"
  },
  {
    "key": "roles.view",
    "description": "roles view"
  },
  {
    "key": "roles.create",
    "description": "roles create"
  },
  {
    "key": "roles.update",
    "description": "roles update"
  },
  {
    "key": "roles.assign",
    "description": "roles assign"
  },
  {
    "key": "permissions.view",
    "description": "permissions view"
  },
  {
    "key": "conversations.view.own",
    "description": "conversations view own"
  },
  {
    "key": "conversations.view.team",
    "description": "conversations view team"
  },
  {
    "key": "conversations.view.organization",
    "description": "conversations view organization"
  },
  {
    "key": "conversations.reply",
    "description": "conversations reply"
  },
  {
    "key": "conversations.assign",
    "description": "conversations assign"
  },
  {
    "key": "conversations.resolve",
    "description": "conversations resolve"
  },
  {
    "key": "whatsapp.send",
    "description": "whatsapp send"
  },
  {
    "key": "whatsapp.templates.view",
    "description": "whatsapp templates view"
  },
  {
    "key": "whatsapp.templates.manage",
    "description": "whatsapp templates manage"
  },
  {
    "key": "messenger.send",
    "description": "messenger send"
  },
  {
    "key": "instagram.send",
    "description": "instagram send"
  },
  {
    "key": "contacts.view",
    "description": "contacts view"
  },
  {
    "key": "contacts.create",
    "description": "contacts create"
  },
  {
    "key": "contacts.update",
    "description": "contacts update"
  },
  {
    "key": "labels.view",
    "description": "labels view"
  },
  {
    "key": "labels.manage",
    "description": "labels manage"
  },
  {
    "key": "campaigns.view",
    "description": "campaigns view"
  },
  {
    "key": "campaigns.create",
    "description": "campaigns create"
  },
  {
    "key": "campaigns.send",
    "description": "campaigns send"
  },
  {
    "key": "teams.view",
    "description": "teams view"
  },
  {
    "key": "teams.manage",
    "description": "teams manage"
  },
  {
    "key": "calls.view.own",
    "description": "calls view own"
  },
  {
    "key": "calls.view.team",
    "description": "calls view team"
  },
  {
    "key": "calls.view.organization",
    "description": "calls view organization"
  },
  {
    "key": "calls.inbound",
    "description": "calls inbound"
  },
  {
    "key": "calls.outbound",
    "description": "calls outbound"
  },
  {
    "key": "calls.transfer",
    "description": "calls transfer"
  },
  {
    "key": "recordings.play",
    "description": "recordings play"
  },
  {
    "key": "recordings.download",
    "description": "recordings download"
  },
  {
    "key": "sip.view.own",
    "description": "sip view own"
  },
  {
    "key": "sip.assign",
    "description": "sip assign"
  },
  {
    "key": "sip.manage",
    "description": "sip manage"
  },
  {
    "key": "ringgroups.view",
    "description": "ringgroups view"
  },
  {
    "key": "ringgroups.manage",
    "description": "ringgroups manage"
  },
  {
    "key": "pbx.routing.view",
    "description": "pbx routing view"
  },
  {
    "key": "pbx.routing.manage",
    "description": "pbx routing manage"
  },
  {
    "key": "pbx.routing.apply",
    "description": "pbx routing apply"
  },
  {
    "key": "reports.view",
    "description": "reports view"
  },
  {
    "key": "reports.export",
    "description": "reports export"
  },
  {
    "key": "channels.view",
    "description": "channels view"
  },
  {
    "key": "channels.manage",
    "description": "channels manage"
  },
  {
    "key": "webchat.view",
    "description": "webchat view"
  },
  {
    "key": "webchat.manage",
    "description": "webchat manage"
  },
  {
    "key": "settings.view",
    "description": "settings view"
  },
  {
    "key": "settings.manage",
    "description": "settings manage"
  },
  {
    "key": "audit.view",
    "description": "audit view"
  },
  {
    "key": "notifications.view",
    "description": "notifications view"
  },
  {
    "key": "organizations.manage",
    "description": "organizations manage"
  },
  {
    "key": "subscriptions.manage",
    "description": "subscriptions manage"
  }
];

export const grants = {
  "ADMIN": [
    "audit.view",
    "calls.inbound",
    "calls.outbound",
    "calls.transfer",
    "calls.view.organization",
    "calls.view.own",
    "calls.view.team",
    "campaigns.create",
    "campaigns.send",
    "campaigns.view",
    "channels.manage",
    "channels.view",
    "contacts.create",
    "contacts.update",
    "contacts.view",
    "conversations.assign",
    "conversations.reply",
    "conversations.resolve",
    "conversations.view.organization",
    "conversations.view.own",
    "conversations.view.team",
    "dashboard.view",
    "instagram.send",
    "labels.manage",
    "labels.view",
    "messenger.send",
    "notifications.view",
    "pbx.routing.view",
    "permissions.view",
    "recordings.download",
    "recordings.play",
    "reports.export",
    "reports.view",
    "ringgroups.manage",
    "ringgroups.view",
    "roles.assign",
    "roles.create",
    "roles.update",
    "roles.view",
    "settings.manage",
    "settings.view",
    "sip.assign",
    "sip.manage",
    "sip.view.own",
    "teams.manage",
    "teams.view",
    "users.create",
    "users.suspend",
    "users.update",
    "users.view",
    "webchat.manage",
    "webchat.view",
    "whatsapp.send",
    "whatsapp.templates.manage",
    "whatsapp.templates.view"
  ],
  "MANAGER": [
    "calls.inbound",
    "calls.outbound",
    "calls.transfer",
    "calls.view.organization",
    "calls.view.own",
    "calls.view.team",
    "campaigns.view",
    "contacts.create",
    "contacts.update",
    "contacts.view",
    "conversations.assign",
    "conversations.reply",
    "conversations.resolve",
    "conversations.view.organization",
    "conversations.view.own",
    "conversations.view.team",
    "dashboard.view",
    "instagram.send",
    "labels.view",
    "messenger.send",
    "notifications.view",
    "recordings.play",
    "reports.export",
    "reports.view",
    "sip.view.own",
    "teams.view",
    "whatsapp.send",
    "whatsapp.templates.view"
  ],
  "SUPERVISOR": [
    "calls.inbound",
    "calls.outbound",
    "calls.transfer",
    "calls.view.own",
    "calls.view.team",
    "contacts.view",
    "conversations.assign",
    "conversations.reply",
    "conversations.resolve",
    "conversations.view.own",
    "conversations.view.team",
    "dashboard.view",
    "instagram.send",
    "messenger.send",
    "notifications.view",
    "reports.view",
    "sip.view.own",
    "teams.view",
    "whatsapp.send",
    "whatsapp.templates.view"
  ],
  "AGENT": [
    "calls.inbound",
    "calls.outbound",
    "calls.transfer",
    "calls.view.own",
    "contacts.view",
    "conversations.reply",
    "conversations.view.own",
    "dashboard.view",
    "instagram.send",
    "messenger.send",
    "notifications.view",
    "sip.view.own",
    "whatsapp.send"
  ],
  "SALES": [
    "calls.inbound",
    "calls.outbound",
    "calls.transfer",
    "calls.view.own",
    "contacts.create",
    "contacts.update",
    "contacts.view",
    "conversations.reply",
    "conversations.view.own",
    "dashboard.view",
    "instagram.send",
    "messenger.send",
    "notifications.view",
    "sip.view.own",
    "whatsapp.send"
  ],
  "REPORT_VIEWER": [
    "dashboard.view",
    "reports.view"
  ]
} as const;

