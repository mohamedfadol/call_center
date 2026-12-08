import { Router } from 'express';
import { getPlatformConfig } from './platform.config';

const router = Router();

router.use((req, res, next) => {
    try {
        const config = getPlatformConfig();

        if (req.hostname.toLowerCase() !== config.host) {
            res.sendStatus(404);
            return;
        }

        res.setHeader('Cache-Control', 'no-store');
        next();
    } catch (error) {
        next(error);
    }
});

router.get('/site', (_req,res) => res.render('platform/site', {title:'Bevatel'}));
router.get('/landing', (_req,res) => res.render('platform/landing', {title:'Landing Page'}));

router.get('/login', (_req, res) => {
    res.render('platform/login', {
        title: 'Platform Login',
    });
});

router.get('/organizations', (_req, res) => {
    res.render('platform/organizations', { title: 'Organizations' });
});

router.get('/users', (_req,res)=>res.render('platform/access',{title:'Platform Users',section:'users'}));
router.get('/roles', (_req,res)=>res.render('platform/access',{title:'Roles',section:'roles'}));
router.get('/permissions', (_req,res)=>res.render('platform/access',{title:'Permissions',section:'permissions'}));
router.get('/registrations', (_req,res) => res.render('platform/registrations',{title:'Registrations'}));
router.get('/billing', (_req,res) => res.render('platform/billing',{title:'Billing'}));
router.get('/subscriptions', (_req,res) => res.render('platform/subscriptions',{title:'Subscriptions'}));
router.get('/plans', (_req,res) => res.render('platform/plans',{title:'Packages'}));
router.get('/dashboard', (_req, res) => {
    res.render('platform/dashboard', {
        title: 'Platform Dashboard',
    });
});

router.get('/', (_req, res) => {
    res.redirect('/platform/dashboard');
});

export default router;