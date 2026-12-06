import 'dotenv/config';
import { GrandstreamClient } from '../src/modules/grandstream/grandstream.client';

type Route = {
  inbound_rt_index: number;
  trunk_index: number;
  inbound_rt_name?: string;
  did_pattern_match_list?: string;
  destination_type?: string;
  ringgroup?: string;
  account?: string;
  out_of_service?: string;
};

async function main() {
  const client = new GrandstreamClient();

  try {
    const result = await client.authenticatedRequest<{
      inbound_route: Route[];
      total_item?: number;
      total_page?: number;
    }>('listInboundRoute');

    if ((result.response?.total_page ?? 1) > 1) {
      throw new Error('Route list is paginated; full audit required');
    }

    const routes = result.response?.inbound_route ?? [];

    console.table(routes.map((route) => ({
      id: route.inbound_rt_index,
      trunk: route.trunk_index,
      name: route.inbound_rt_name,
      pattern: route.did_pattern_match_list,
      destination: route.destination_type,
      ringGroup: route.ringgroup,
      extension: route.account,
      disabled: route.out_of_service,
    })));
  } finally {
    await client.logout();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});