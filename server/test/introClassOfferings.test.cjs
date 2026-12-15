const test = require('node:test');
const assert = require('node:assert/strict');

// Services validate configuration at import time; these tests make no network calls.
for (const name of [
  'MONGO_URI', 'AUTH0_SECRET', 'AUTH0_DOMAIN', 'AUTH0_CLIENT_ID',
  'AUTH0_CLIENT_SECRET', 'AUTH0_AUDIENCE', 'APP_BASE_URL', 'SQUARE_ACCESS_TOKEN',
  'SQUARE_RETAIL_LOCATION_ID', 'INTRO_CLASS_CATALOG_OBJECT_ID',
  'DROP_IN_CATALOG_OBJECT_ID',
]) {
  process.env[name] = `test-${name}`;
}

const { SquareCatalogService, squareCatalogService } = require('../dist/services/square/SquareCatalogService');
const { IntroClassOfferingsService } = require('../dist/services/square/introClassOfferingsService');

test('intro class offerings request inventory for variations, not the parent item', async (t) => {
  t.mock.method(squareCatalogService, 'getObjectById', async () => ({
    type: 'ITEM',
    id: 'parent-item',
    itemData: {
      name: 'Intro classes',
      variations: [
        { type: 'ITEM_VARIATION', id: 'available', itemVariationData: { name: 'Available class' } },
        { type: 'ITEM_VARIATION', id: 'full', itemVariationData: { name: 'Full class' } },
      ],
    },
  }));
  const inventory = t.mock.method(squareCatalogService, 'getInventoryByCatalogObjectIds', async () => [
    { catalogObjectId: 'available', state: 'IN_STOCK', quantity: '3' },
    { catalogObjectId: 'full', state: 'IN_STOCK', quantity: '0' },
  ]);

  const result = await new IntroClassOfferingsService().getIntroClassOfferings();
  assert.deepEqual(inventory.mock.calls[0].arguments, [['available', 'full']]);
  assert.deepEqual(result.variations.map(({ id, quantity }) => ({ id, quantity })), [
    { id: 'available', quantity: '3' },
    { id: 'full', quantity: '0' },
  ]);
});

test('inventory query fetches all in-stock pages for the configured location', async () => {
  const service = new SquareCatalogService();
  let request;
  service.client = {
    inventory: {
      batchGetCounts: async (args) => {
        request = args;
        return (async function* () {
          yield { catalogObjectId: 'first', quantity: '2' };
          yield { catalogObjectId: 'second', quantity: '4' };
        })();
      },
    },
  };

  const counts = await service.getInventoryByCatalogObjectIds(['first', 'second']);
  assert.deepEqual(request, {
    catalogObjectIds: ['first', 'second'],
    locationIds: ['test-SQUARE_RETAIL_LOCATION_ID'],
    states: ['IN_STOCK'],
  });
  assert.deepEqual(counts.map(count => count.quantity), ['2', '4']);
  assert.deepEqual(await service.getInventoryByCatalogObjectIds([]), []);
});