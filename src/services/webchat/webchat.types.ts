export type WebChatSessionPayload = {
  sessionId: string;
  visitorId: string;
  organizationId: string;
  widgetId: string;
  type: 'WEBCHAT_VISITOR';
};

export type CreateWebChatSessionInput = {
  widgetKey: string;
  origin?: string;
  userAgent?: string;
  ip?: string;
};

export type WebChatWidgetPublicConfig = {
  id: string;
  name: string;
  title: string;
  welcomeMessage: string | null;
  primaryColor: string;
  position: string;
};