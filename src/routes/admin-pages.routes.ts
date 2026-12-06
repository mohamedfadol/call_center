import { Router } from 'express';
import path from 'node:path';
import fs from 'node:fs';

interface AdminPageScript {
    src: string;
    defer?: boolean;
}

interface AdminPageOptions {
    title: string;
    file: string;

    bootstrap?: boolean;
    bootstrapIcons?: boolean;
    googleFonts?: boolean;
    quill?: boolean;

    sharedCss?: boolean;
    sidebar?: boolean;
    header?: boolean;
    toast?: boolean;
    softphone?: boolean;
    socket?: boolean;
    notifications?: boolean;
    notificationStyles?: boolean;

    pageStyles?: string[];
    pageScripts?: (string | AdminPageScript)[];
}

const defaults: Omit<AdminPageOptions, 'title' | 'file'> = {
    bootstrap: false,
    bootstrapIcons: false,
    googleFonts: false,
    quill: false,
    sharedCss: false,
    sidebar: true,
    header: true,
    toast: true,
    softphone: true,
    socket: false,
    notifications: true,
    notificationStyles: true,
    pageStyles: [],
    pageScripts: [],
};

const pages: Record<string, AdminPageOptions> = {
    '/dashboard': {
        title: 'Dashboard',
        file: 'dashboard',
        bootstrap: false,
        bootstrapIcons: false,
        googleFonts: false,
        quill: false,
        sharedCss: true,
        sidebar: true,
        header: true,
        toast: false,
        softphone: true,
        socket: true,
        notifications: true,
        notificationStyles: true,
        pageStyles: [
            'dashboard.css',
        ],
        pageScripts: [
            'dashboard.js',
        ],
    },

    '/conversations': {
        title: 'Conversations',
        file: 'conversations',
        googleFonts: true,
        bootstrap: true,
        bootstrapIcons: true,
        quill: true,
        sharedCss: true,
        socket: true,
        sidebar: true,
        header: true,
        toast: true,
        softphone: true,
        notifications: true,
        notificationStyles: true,
        pageStyles: [
            'app.css',
            'inbox-option.css',
        ],
        pageScripts: [
            {
                src: '/admin/assets/composer.js',
                defer: true,
            },
            'inbox-layout.js',
            'app.js',
            'assignment-widget.js',
        ],
    },

    '/contacts': {
        title: 'Contacts',
        file: 'contacts',
        bootstrap: true,
        bootstrapIcons: true,
        googleFonts: false,
        quill: false,
        sharedCss: true,
        sidebar: true,
        header: true,
        toast: true,
        softphone: true,
        socket: false,
        notifications: true,
        notificationStyles: true,
        pageStyles: [
            'contacts.css',
        ],

        pageScripts: [
            'contacts.js',
        ],
    },

    '/channels': {
        title: 'Channels',
        file: 'channels',
        bootstrap: true,
        bootstrapIcons: true,
        googleFonts: true,
        quill: false,
        sharedCss: false,
        sidebar: true,
        header: true,
        toast: true,
        softphone: true,
        socket: false,
        notifications: true,
        notificationStyles: true,
        pageStyles: [
            'channels.css',
        ],
        pageScripts: [
            'channels.js',
        ],
    },

    '/users': {
        title: 'Users',
        file: 'users',
        bootstrap: true,
        bootstrapIcons: false,
        googleFonts: false,
        quill: false,
        sharedCss: true,
        sidebar: true,
        header: true,
        toast: true,
        softphone: true,
        socket: false,
        notifications: true,
        notificationStyles: false,
        pageStyles: [
            'users.css',
        ],
        pageScripts: [
            'users.js',
        ],
    },

    '/pbx-servers': {
        title: 'PBX Servers', 
        file: 'pbx-servers', 
        bootstrap: true, 
        sharedCss: true, 
        sidebar: true, 
        header: true, 
        toast: true, 
        softphone: true, 
        notifications: true, 
        pageStyles: ['users.css'], 
        pageScripts: ['pbx-servers.js'],
    },
    '/roles': {
        title: 'Roles',
        file: 'rbac-management',
        bootstrap: true,
        bootstrapIcons: false,
        googleFonts: false,
        quill: false,
        sharedCss: true,
        sidebar: true,
        header: true,
        toast: true,
        softphone: true,
        socket: false,
        notifications: true,
        notificationStyles: false,
        pageStyles: [
            'users.css',
        ],
        pageScripts: [
            'rbac-management.js',
        ],
    },

    '/permissions': {
        title: 'Permissions',
        file: 'rbac-management',
        bootstrap: true,
        bootstrapIcons: false,
        googleFonts: false,
        quill: false,
        sharedCss: true,
        sidebar: true,
        header: true,
        toast: true,
        softphone: true,
        socket: false,
        notifications: true,
        notificationStyles: false,
        pageStyles: [
            'users.css',
        ],
        pageScripts: [
            'rbac-management.js',
        ],
    },

    '/user-role-assignments': {
        title: 'User Role Assignments',
        file: 'rbac-management',
        bootstrap: true,
        bootstrapIcons: false,
        googleFonts: false,
        quill: false,
        sharedCss: true,
        sidebar: true,
        header: true,
        toast: true,
        softphone: true,
        socket: false,
        notifications: true,
        notificationStyles: false,
        pageStyles: [
            'users.css',
        ],
        pageScripts: [
            'rbac-management.js',
        ],
    },

    '/teams': {
        title: 'Teams',
        file: 'teams',
        bootstrap: true,
        bootstrapIcons: true,
        googleFonts: false,
        quill: false,
        sharedCss: false,
        sidebar: true,
        header: true,
        toast: true,
        softphone: true,
        socket: false,
        notifications: true,
        notificationStyles: true,
        pageStyles: [
            'teams.css',
        ],
        pageScripts: [
            'teams.js',
        ],
    },
  
    '/profile': {
        title: 'My Profile',
        file: 'profile',
        bootstrap: false,
        bootstrapIcons: false,
        googleFonts: false,
        quill: false,
        sharedCss: true,
        sidebar: true,
        header: true,
        toast: true,
        softphone: true,
        socket: true,
        notifications: true,
        notificationStyles: true,
        pageStyles: [
            'profile.css',
        ],
        pageScripts: [
            'profile.js',
        ],
    },

    '/campaigns': {
        title: 'WhatsApp Campaigns',
        file: 'campaigns',
        bootstrap: true,
        bootstrapIcons: true,
        googleFonts: true,
        quill: false,
        sharedCss: false,
        sidebar: true,
        header: true,
        toast: true,
        softphone: true,
        socket: false,
        notifications: true,
        notificationStyles: true,
        pageStyles: [
            'campaigns.css',
        ],
        pageScripts: [
            'campaigns.js',
        ],
    },

    '/reports': {
        title: 'Reports',
        file: 'reports',
        bootstrap: false,
        bootstrapIcons: false,
        googleFonts: false,
        quill: false,
        sharedCss: true,
        sidebar: true,
        header: true,
        toast: false,
        softphone: true,
        socket: false,
        notifications: true,
        notificationStyles: true,
        pageStyles: [
            'reports.css',
        ],
        pageScripts: [
            'reports.js',
        ],
    },

    '/notifications': {
        title: 'Notifications',
        file: 'notifications',
        bootstrap: false,
        bootstrapIcons: false,
        googleFonts: false,
        quill: false,
        sharedCss: false,
        sidebar: true,
        header: true,
        toast: false,
        softphone: true,
        socket: false,
        notifications: false,
        notificationStyles: true,
        pageStyles: [
            'notifications-page.css',
        ],
        pageScripts: [
            {
                src: 'notifications-page.js',
                defer: true,
            },
        ],
    },

    '/sip-management': {
        title: 'SIP Management', 
        file: 'sip-management',
        bootstrap: true, 
        bootstrapIcons: true, 
        googleFonts: true,
        pageStyles: ['sip-management.css'], 
        pageScripts: ['sip-management.js'],
    },

    '/pbx-routing': {
        title: 'PBX Routing', 
        file: 'pbx-routing',
        bootstrap: true, 
        bootstrapIcons: true, 
        googleFonts: true,
        pageStyles: ['pbx-routing.css'], 
        pageScripts: ['pbx-routing.js'],
    },

    '/ring-groups': {
        title: 'Ring Groups',
        file: 'ring-groups',
        bootstrap: true,
        bootstrapIcons: true,
        googleFonts: true,
        quill: false,
        sharedCss: false,
        sidebar: true,
        header: true,
        toast: true,
        softphone: true,
        socket: false,
        notifications: true,
        notificationStyles: true,
        pageStyles: [
            'ring-groups.css',
        ],
        pageScripts: [
            'ring-groups.js',
        ],
    },

    '/whatsapp-templates': {
        title: 'Whatsapp Templates',
        file: 'whatsapp-templates',
        bootstrap: true,
        bootstrapIcons: true,
        googleFonts: true,
        quill: false,
        sharedCss: false,
        sidebar: true,
        header: true,
        toast: true,
        softphone: true,
        socket: false,
        notifications: true,
        notificationStyles: true,
        pageStyles: [
            'whatsapp-templates.css',
        ],
        pageScripts: [
            'whatsapp-templates.js',
        ],
    },

    '/call-recordings': {
        title: 'Call Recordings',
        file: 'call-recordings',
        bootstrap: true,
        bootstrapIcons: true,
        googleFonts: true,
        quill: false,
        sharedCss: false,
        sidebar: true,
        header: true,
        toast: true,
        softphone: true,
        socket: false,
        notifications: true,
        notificationStyles: true,
        pageStyles: [
            'call-recordings.css',
        ],
        pageScripts: [
            'call-recordings.js',
        ],
    },

    '/register-organization': {
        title: 'Create Organization',
        file: 'register-organization',
        bootstrap: false,
        bootstrapIcons: false,
        googleFonts: false,
        quill: false,
        sharedCss: false,
        sidebar: false,
        header: false,
        toast: true,
        softphone: false,
        socket: false,
        notifications: false,
        notificationStyles: false,
        pageStyles: [
            'register-organization.css',
        ],
        pageScripts: [
            'register-organization.js',
        ],
    },
};

export function createAdminPagesRouter(webPath: string,viewsPath: string): Router {
    const router = Router();
    router.use((_req, res, next) => { res.vary('Sec-Fetch-Dest'); next(); });  
    router.use((req, res, next) => {
        if (process.env.BEVATEL_PERSISTENT_SHELL_ENABLED !== 'true') return next();
        if (req.method !== 'GET' || req.get('Sec-Fetch-Dest') !== 'document') return next();
        const route = req.path.replace(/\/$/, '') || '/';
        if (route !== '/' && (!Object.prototype.hasOwnProperty.call(pages, route) || pages[route].softphone === false)) return next();
        res.setHeader('Cache-Control', 'no-store');
        return res.render('admin/pages/persistent-shell',
            { initialPath: '/admin' + (route === '/' ? '/' : route) + (req.originalUrl.includes('?') ? '?' + req.originalUrl.split('?').slice(1).join('?') : '') });
    });
    router.get('/', (_req, res) => {
        return res.sendFile(path.join(webPath, 'index.html'),);
    });
 
    for (const [route, page] of Object.entries(pages)) {
        router.get(route, (_req, res) => {
            const templatePath = path.join(viewsPath,'admin','pages',`${page.file}.ejs`,);
            if (!fs.existsSync(templatePath)) {
                return res.sendFile(path.join(webPath,`${page.file}.html`,),);
            }

            return res.render(
                `admin/pages/${page.file}`,
                {
                    ...defaults,
                    ...page,
                    activePage: page.file,
                },
            );
        });
    }

    router.get('/softphone', (_req, res) => {
        return res.sendFile(path.join(webPath, 'softphone.html'),);
    });

    return router;
}