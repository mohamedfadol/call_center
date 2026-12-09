import { profilePerformance } from './profile-performance';
import {Router,} from 'express';
import {authMiddleware,} from '../../../middleware/auth.middleware';
import type {ProfileController,} from '../controllers/profile.controller';

export function createProfileRouter(controller: ProfileController,): Router {
    const router = Router();
    router.use(authMiddleware);
    router.get('/performance', profilePerformance);
    router.get('/',controller.show);
    router.patch('/',controller.update);
    router.patch('/password',controller.updatePassword);
    return router;
}