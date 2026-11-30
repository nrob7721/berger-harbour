// Maintenance mode (§11.3): runs before every request to the booking project. The logic lives in ../maintenance.
import { handleMaintenance, type MaintenanceEnv } from '../maintenance/maintenance';

export const onRequest: PagesFunction<MaintenanceEnv> = ({ request, env, next }) =>
  handleMaintenance(request, env, () => next());
