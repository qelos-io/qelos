import { getRouter } from '@qelos/api-kit';
import populateUser from '../middleware/populate-user';
import { onlyAuthenticated, onlyPrivileged } from '../middleware/auth-check';
import { initiateCheckout, cancelSubscription } from '../controllers/checkout';
import { getProviderPayment, listProviderPayments } from '../controllers/provider-payments';
import { handleWebhook } from '../controllers/webhooks';

const router = getRouter();

router
  .post('/api/checkout', populateUser, onlyAuthenticated, initiateCheckout)
  .put('/api/checkout/:subscriptionId/cancel', populateUser, onlyAuthenticated, cancelSubscription)
  .get('/api/payments/transactions', populateUser, onlyPrivileged, listProviderPayments)
  .get('/api/payments/transactions/:paymentId', populateUser, onlyPrivileged, getProviderPayment)
  .post('/api/payments/webhooks/:providerKind', handleWebhook);

export default router;
