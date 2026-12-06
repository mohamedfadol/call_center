import {Router} from 'express';
import {ConversationController} from '../controllers/conversation.controller';

export function createConversationRouter(controller: ConversationController): Router 
{
    const router = Router(); 
    router.get('/',controller.index);
    router.get('/:id',controller.show);
    router.patch('/:id/status',controller.updateStatus);
    router.patch('/:id/assignment',controller.assign);
    router.patch('/:id/priority',controller.updatePriority);
    return router;
}