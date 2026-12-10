import pushRouter from './modules/push-notifications/push.routes';
import pbxServersRouter from './modules/pbx/pbx.routes';
import rbacManagementRouter from './modules/rbac/management.routes';
import customerSiteRouter from './modules/platform/landing/customer-site.routes';
import platformWebRouter from './modules/platform/platform-web.routes';
import 'dotenv/config';
 
import path from 'path';
import { fileURLToPath } from 'url';

import express, {
  type ErrorRequestHandler,
  type Request,
  type Response,
} from 'express'; 
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import {Prisma} from '../generated/prisma/client'; 
import {createAdminPagesRouter,} from './routes/admin-pages.routes';
import platformRouter from './modules/platform/platform.routes';

const widgetFrameSecurity = helmet({
    frameguard: false,
    crossOriginResourcePolicy: {policy: 'cross-origin'},
    contentSecurityPolicy: {
        directives: {
            ...helmet.contentSecurityPolicy.getDefaultDirectives(),
            'frame-ancestors': ["'self'",'https:'],
        },
    },
});

const widgetScriptSecurity = helmet({
  crossOriginResourcePolicy: {policy: 'cross-origin'},
  contentSecurityPolicy: false,
});

const globalSecurity = helmet({
  crossOriginResourcePolicy: false,
  contentSecurityPolicy: false,
});

import registerOrganizationRouter from './services/identity/register-organization.routes';
import authRouter from './services/identity/auth.routes'; 
import inboxesRouter from './services/conversations/inboxes.routes';
import labelsRouter from './services/conversations/labels.routes';
import registerRouter from './services/identity/register.routes';
import adminUsersRouter from './services/identity/admin-users.routes';
import unreadRouter from './services/conversations/unread.routes';
import metaRouter from './services/meta/meta.routes';
import metaWebhookRouter from './services/meta/webhook.routes';
import whatsappStartConversationRouter from './services/meta/whatsapp-start-conversation.routes';
import dashboardRoutes from './services/dashboard/dashboard.routes';

import webChatRouter from './services/webchat/webchat.routes';    
import conversationAttachmentRoutes from './routes/conversation-attachments.routes';
import {reportRouter,} from './modules/reports';
import {contactRouter,} from './modules/contacts';
import {profileRouter,} from './modules/profile';

import notificationRouter from './services/notifications/notification.routes';


import {campaignRouter,} from './modules/campaigns';
import './modules/campaigns/workers/campaign.worker';
import { startContactAutomation } from './modules/contacts/services/contact-automation';
startContactAutomation();
import { registerSupportModules } from './modules/register';
import {authMiddleware, AuthenticatedRequest} from './middleware/auth.middleware';

import {conversationRouter} from './modules/conversations';

import { createAgentPresenceRouter } from './modules/agent-presence/routes/agent-presence.routes';

import { createPbxRingGroupsRouter } from "./modules/sip/routes/pbx-ring-groups.routes";  
import { createPbxIncomingCallsRouter } from './modules/sip/routes/pbx-incoming-calls.routes';
import prisma from '../shared/prisma';

 
const app = express();
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

type ApiErrorResponse = {
  success: false;
  message: string;
  code?: string;
  errors?: unknown;
  details?: unknown;
  stack?: string;
};

 
app.use((req, res, next) => {
  if (req.path === '/widget/widget.html') {
    return widgetFrameSecurity(req, res, next);
  }

  if (req.path === '/widget/bevatel-chat.js') {
    return widgetScriptSecurity(req, res, next);
  }

  return globalSecurity(req, res, next);
});

function getPrismaReadableMessage(
  error: Prisma.PrismaClientKnownRequestError,
): string {
  switch (error.code) {
    case 'P2000':
      return 'One of the provided values is too long.';
    case 'P2001':
      return 'The requested record does not exist.';
    case 'P2002': {
      const target = Array.isArray(error.meta?.target) ? error.meta.target.join(', ') : String(error.meta?.target ?? 'field');
      return `A record already exists with the same value for: ${target}.`;
    }

    case 'P2003':
      return 'The requested operation references a related record that does not exist.';
    case 'P2011':
      return 'A required database field cannot be null.';
    case 'P2012':
      return 'A required value is missing.';
    case 'P2014':
      return 'The requested operation violates a required database relationship.';
    case 'P2024':
      return 'The database connection pool timed out. Please try again.';
    case 'P2025':
      return 'The requested record was not found.';
    case 'P2034':
      return 'The database transaction failed because of a conflict. Please try again.';
    case 'P2039':
      return 'The application could not acquire a database connection from the connection pool.';
    default:
      return `Database operation failed with error code ${error.code}.`;
  }
}
 

app.use(cors(),);
app.use(morgan('dev'),);
app.use('/webhooks/meta', metaWebhookRouter);
app.use(express.json({ limit: '5mb' }));
app.use(express.urlencoded({extended: true,limit: '5mb',}),);

app.use(
    '/webhooks/meta',
    express.json({
        limit: '5mb',
        verify: (request, _response, buffer) => {(request as express.Request & {rawBody?: Buffer;}).rawBody = Buffer.from(buffer);},
    }),
    metaWebhookRouter,
);

const webPath = path.join(__dirname, 'web');
const viewsPath = path.resolve(process.cwd(),'src','views',);
app.set('view engine', 'ejs');
app.set('views', viewsPath);
app.locals.assetVersion = process.env.ASSET_VERSION || '1';
app.use(customerSiteRouter);
app.use('/admin',createAdminPagesRouter(webPath,viewsPath,),);
app.use('/admin',express.static(webPath, {index: false,}),);

 
app.get('/admin/softphone', (_request, response) => {
    return response.sendFile(path.join(webPath, 'softphone.html'));
});

app.use('/widget',express.static(path.join(process.cwd(),'src','web','widget')));
app.use('/api/v1/platform', platformRouter);
app.use('/platform', platformWebRouter);

app.use('/api/dashboard',dashboardRoutes); 

app.get('/health',
  (_request,response,) => {    
    return response
      .status(200)
      .json({   
        success: true,
        service: 'bevatel-api',
        version: 'meta-realtime-1',
        environment: process.env.NODE_ENV ?? 'development',
        port: Number(process.env.PORT ?? 4000,),
      });
  },
);

 
app.use('/api/v1/rbac', rbacManagementRouter);
app.use('/api/v1/pbx', pbxServersRouter);
app.use('/api/auth',authRouter,); 
app.use('/api/contacts',contactRouter); 
app.use('/api/profile',profileRouter);
app.use('/api/conversations',authMiddleware,conversationRouter);

registerSupportModules(app,authMiddleware);

app.use('/api/inboxes',inboxesRouter,);
app.use('/api/labels',labelsRouter,);
app.use('/api/meta',metaRouter,);
app.use('/api/whatsapp',whatsappStartConversationRouter,);
app.use('/api/auth',registerRouter,);
app.use('/api/admin/users',adminUsersRouter,); 
app.use('/api/unread', authMiddleware, unreadRouter);
app.use('/api/push', authMiddleware, pushRouter);
app.use('/api/auth',registerOrganizationRouter,);
app.use('/api/campaigns',campaignRouter);
app.use('/api/reports',reportRouter);
app.use('/api/webchat',webChatRouter);
app.use('/api/notifications', notificationRouter); 
app.use(
  '/api/pbx/ring-groups',
  authMiddleware,
  createPbxRingGroupsRouter({
    prisma,
    getContext: async (req: Request) => {
      const user = (req as AuthenticatedRequest).user;
      if (!user) {
        const error = new Error('Unauthorized');
        Object.assign(error, { status: 401 });
        throw error;
      }

      return {
        userId: user.id,
        organizationId: user.organizationId,
        canManage: ['SUPER_ADMIN', 'ADMIN'].includes(
          user.role.toUpperCase()
        ),
      };
    },

    validateMembers: async (organizationId, members) => {
      if (members.length === 0) {
        return false;
      }

      const userIds = members.map(member => member.userId);
      const users = await prisma.user.findMany({
        where: {
          organizationId,
          id: {
            in: userIds,
          },
          status: 'ACTIVE',
        },
        select: {
          id: true,
        },
      });

      if (users.length !== new Set(userIds).size) {
        return false;
      }

      const sipExtensions = await prisma.sipAgentExtension.findMany({
        where: {
          organizationId,
          enabled: true,
          userId: {
            in: userIds,
          },
        },
        select: {
          userId: true,
          extension: true,
        },
      });
      return members.every(member =>sipExtensions.some(sip => sip.userId === member.userId && sip.extension === member.extension));
    },
  }),
);

app.use('/api/pbx/incoming-calls',authMiddleware,createPbxIncomingCallsRouter(prisma),);

app.use('/api', authMiddleware, conversationAttachmentRoutes);

app.use('/api/agent-presence', authRouter,
  createAgentPresenceRouter((req) => { 
    const user = (req as any).user;
    if (!user?.id || !user?.organizationId) {
      return null;
    }

    return {
      userId: String(user.id),
      organizationId: String(user.organizationId),
    };
  }),
);


app.use((request: Request,response: Response) => {
    return response
      .status(404)
      .json({
        success: false,
        message: `Route ${request.method} ${request.originalUrl} was not found.`,
        code: 'ROUTE_NOT_FOUND',
      });
  },
);

 

const errorHandler: ErrorRequestHandler =
  (error,request,response,_next,) => {
    console.error('');
    console.error('========================================',);
    console.error('APPLICATION ERROR',);
    console.error('========================================',);
    console.error('Method:',request.method,);
    console.error('URL:',request.originalUrl,);
    console.error('IP:',request.ip,);
    console.error('Timestamp:',new Date().toISOString(),);
    console.error('Error:',error,);

    if (error instanceof Error) {
      console.error('Message:',error.message,);
      console.error('Stack:',error.stack,);
    }

    console.error('========================================',);
    console.error('');

    if (error instanceof SyntaxError &&'body' in error) {
      const body: ApiErrorResponse = {
        success: false,
        message: 'The request contains invalid JSON.',
        code: 'INVALID_JSON',
      };
      if (process.env.NODE_ENV !=='production') {
        body.details = error.message;
      }
      return response.status(400).json(body);
    }

    if (error instanceof Prisma.PrismaClientKnownRequestError ) {
      let statusCode = 500;
      if (error.code === 'P2025') {
        statusCode = 404;
      }

      if (error.code === 'P2002') {
        statusCode = 409;
      }

      if (error.code === 'P2000' || error.code === 'P2011' || error.code === 'P2012' || error.code === 'P2014') {
        statusCode = 422;
      }

      if (error.code === 'P2024' ||error.code === 'P2039') {
        statusCode = 503;
      }

      const body: ApiErrorResponse = {
        success: false,
        message: getPrismaReadableMessage(error),
        code: error.code,
      };

      if (process.env.NODE_ENV !== 'production' ) {
        body.details = error.meta;
      }
      return response.status(statusCode).json(body);
    }


    if (error instanceof Prisma.PrismaClientValidationError ) {
      return response
        .status(422)
        .json({
          success: false,
          message: 'The database request contains invalid or missing data.',
          code: 'PRISMA_VALIDATION_ERROR',
          ...(process.env.NODE_ENV !== 'production' ? {details: error.message} : {}),
        });
    }

    if (error instanceof Prisma.PrismaClientInitializationError ) {
      return response
        .status(503)
        .json({
          success: false,
          message: 'The database is currently unavailable. Please try again later.',
          code: 'DATABASE_UNAVAILABLE',
          ...(process.env.NODE_ENV !== 'production' ? {details: error.message} : {}),
        });
    }
 
    if (error instanceof Error) {
      const customError =
        error as Error & {
          statusCode?: number;
          status?: number;
          code?: string;
          details?: unknown;
        };

      const statusCode = customError.statusCode ?? customError.status ?? 500;
      return response
        .status(statusCode)
        .json({
          success: false,
          message: customError.message || 'An unexpected server error occurred.',
          code: customError.code ?? 'INTERNAL_SERVER_ERROR',
          ...(customError.details !== undefined ? {details: customError.details, } : {}),
          ...(process.env.NODE_ENV !== 'production' ? {stack: error.stack,} : {}),
        });
    }

    return response
      .status(500)
      .json({
        success: false,
        message: 'An unexpected server error occurred.',
        code: 'UNKNOWN_SERVER_ERROR',
      });
  };

app.use(errorHandler);
export default app;