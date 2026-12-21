/* eslint-disable */
import * as types from './graphql.js';
import type { TypedDocumentNode as DocumentNode } from '@graphql-typed-document-node/core';

/**
 * Map of all GraphQL operations in the project.
 *
 * This map has several performance disadvantages:
 * 1. It is not tree-shakeable, so it will include all operations in the project.
 * 2. It is not minifiable, so the string of a GraphQL query will be multiple times inside the bundle.
 * 3. It does not support dead code elimination, so it will add unused operations.
 *
 * Therefore it is highly recommended to use the babel or swc plugin for production.
 * Learn more about it here: https://the-guild.dev/graphql/codegen/plugins/presets/preset-client#reducing-bundle-size
 */
type Documents = {
    "\n  query McpFuelOverview {\n    fuelWatch {\n      status {\n        lastSnapshotAt\n        lastPriceAt\n        activeStations\n        currentPrices\n        firstDay\n        historicalPrices\n      }\n      national {\n        fuel\n        median\n        weekAgoMedian\n        stations\n      }\n    }\n  }\n": typeof types.McpFuelOverviewDocument,
    "\n  query McpFuelTrend($fuel: Fuel!, $zone: String!, $days: Int!) {\n    fuelWatch {\n      trend(fuel: $fuel, zone: $zone, days: $days) {\n        day\n        median\n        mean\n        d1\n        d9\n        stations\n      }\n    }\n  }\n": typeof types.McpFuelTrendDocument,
    "\n  query McpFuelCheapest(\n    $fuel: Fuel!\n    $latitude: Float!\n    $longitude: Float!\n    $radiusKm: Float!\n    $limit: Int!\n  ) {\n    fuelWatch {\n      cheapestNear(\n        fuel: $fuel\n        latitude: $latitude\n        longitude: $longitude\n        radiusKm: $radiusKm\n        limit: $limit\n      ) {\n        stationId\n        city\n        latitude\n        longitude\n        roadType\n        price\n        updatedAt\n        distanceKm\n        localMedian\n        localGap\n        nationalGap\n      }\n    }\n  }\n": typeof types.McpFuelCheapestDocument,
    "\n  query McpFuelStation($id: ID!, $fuel: Fuel! = GAZOLE, $days: Int!, $withHistory: Boolean!) {\n    fuelWatch {\n      station(id: $id) {\n        id\n        address\n        city\n        postcode\n        department\n        latitude\n        longitude\n        roadType\n        services\n        open24h\n        prices {\n          fuel\n          price\n          updatedAt\n          outOfStock\n          localMedian\n          localGap\n          nationalGap\n        }\n        history(fuel: $fuel, days: $days) @include(if: $withHistory) {\n          day\n          price\n        }\n      }\n    }\n  }\n": typeof types.McpFuelStationDocument,
};
const documents: Documents = {
    "\n  query McpFuelOverview {\n    fuelWatch {\n      status {\n        lastSnapshotAt\n        lastPriceAt\n        activeStations\n        currentPrices\n        firstDay\n        historicalPrices\n      }\n      national {\n        fuel\n        median\n        weekAgoMedian\n        stations\n      }\n    }\n  }\n": types.McpFuelOverviewDocument,
    "\n  query McpFuelTrend($fuel: Fuel!, $zone: String!, $days: Int!) {\n    fuelWatch {\n      trend(fuel: $fuel, zone: $zone, days: $days) {\n        day\n        median\n        mean\n        d1\n        d9\n        stations\n      }\n    }\n  }\n": types.McpFuelTrendDocument,
    "\n  query McpFuelCheapest(\n    $fuel: Fuel!\n    $latitude: Float!\n    $longitude: Float!\n    $radiusKm: Float!\n    $limit: Int!\n  ) {\n    fuelWatch {\n      cheapestNear(\n        fuel: $fuel\n        latitude: $latitude\n        longitude: $longitude\n        radiusKm: $radiusKm\n        limit: $limit\n      ) {\n        stationId\n        city\n        latitude\n        longitude\n        roadType\n        price\n        updatedAt\n        distanceKm\n        localMedian\n        localGap\n        nationalGap\n      }\n    }\n  }\n": types.McpFuelCheapestDocument,
    "\n  query McpFuelStation($id: ID!, $fuel: Fuel! = GAZOLE, $days: Int!, $withHistory: Boolean!) {\n    fuelWatch {\n      station(id: $id) {\n        id\n        address\n        city\n        postcode\n        department\n        latitude\n        longitude\n        roadType\n        services\n        open24h\n        prices {\n          fuel\n          price\n          updatedAt\n          outOfStock\n          localMedian\n          localGap\n          nationalGap\n        }\n        history(fuel: $fuel, days: $days) @include(if: $withHistory) {\n          day\n          price\n        }\n      }\n    }\n  }\n": types.McpFuelStationDocument,
};

/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 *
 *
 * @example
 * ```ts
 * const query = graphql(`query GetUser($id: ID!) { user(id: $id) { name } }`);
 * ```
 *
 * The query argument is unknown!
 * Please regenerate the types.
 */
export function graphql(source: string): unknown;

/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  query McpFuelOverview {\n    fuelWatch {\n      status {\n        lastSnapshotAt\n        lastPriceAt\n        activeStations\n        currentPrices\n        firstDay\n        historicalPrices\n      }\n      national {\n        fuel\n        median\n        weekAgoMedian\n        stations\n      }\n    }\n  }\n"): (typeof documents)["\n  query McpFuelOverview {\n    fuelWatch {\n      status {\n        lastSnapshotAt\n        lastPriceAt\n        activeStations\n        currentPrices\n        firstDay\n        historicalPrices\n      }\n      national {\n        fuel\n        median\n        weekAgoMedian\n        stations\n      }\n    }\n  }\n"];
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  query McpFuelTrend($fuel: Fuel!, $zone: String!, $days: Int!) {\n    fuelWatch {\n      trend(fuel: $fuel, zone: $zone, days: $days) {\n        day\n        median\n        mean\n        d1\n        d9\n        stations\n      }\n    }\n  }\n"): (typeof documents)["\n  query McpFuelTrend($fuel: Fuel!, $zone: String!, $days: Int!) {\n    fuelWatch {\n      trend(fuel: $fuel, zone: $zone, days: $days) {\n        day\n        median\n        mean\n        d1\n        d9\n        stations\n      }\n    }\n  }\n"];
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  query McpFuelCheapest(\n    $fuel: Fuel!\n    $latitude: Float!\n    $longitude: Float!\n    $radiusKm: Float!\n    $limit: Int!\n  ) {\n    fuelWatch {\n      cheapestNear(\n        fuel: $fuel\n        latitude: $latitude\n        longitude: $longitude\n        radiusKm: $radiusKm\n        limit: $limit\n      ) {\n        stationId\n        city\n        latitude\n        longitude\n        roadType\n        price\n        updatedAt\n        distanceKm\n        localMedian\n        localGap\n        nationalGap\n      }\n    }\n  }\n"): (typeof documents)["\n  query McpFuelCheapest(\n    $fuel: Fuel!\n    $latitude: Float!\n    $longitude: Float!\n    $radiusKm: Float!\n    $limit: Int!\n  ) {\n    fuelWatch {\n      cheapestNear(\n        fuel: $fuel\n        latitude: $latitude\n        longitude: $longitude\n        radiusKm: $radiusKm\n        limit: $limit\n      ) {\n        stationId\n        city\n        latitude\n        longitude\n        roadType\n        price\n        updatedAt\n        distanceKm\n        localMedian\n        localGap\n        nationalGap\n      }\n    }\n  }\n"];
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  query McpFuelStation($id: ID!, $fuel: Fuel! = GAZOLE, $days: Int!, $withHistory: Boolean!) {\n    fuelWatch {\n      station(id: $id) {\n        id\n        address\n        city\n        postcode\n        department\n        latitude\n        longitude\n        roadType\n        services\n        open24h\n        prices {\n          fuel\n          price\n          updatedAt\n          outOfStock\n          localMedian\n          localGap\n          nationalGap\n        }\n        history(fuel: $fuel, days: $days) @include(if: $withHistory) {\n          day\n          price\n        }\n      }\n    }\n  }\n"): (typeof documents)["\n  query McpFuelStation($id: ID!, $fuel: Fuel! = GAZOLE, $days: Int!, $withHistory: Boolean!) {\n    fuelWatch {\n      station(id: $id) {\n        id\n        address\n        city\n        postcode\n        department\n        latitude\n        longitude\n        roadType\n        services\n        open24h\n        prices {\n          fuel\n          price\n          updatedAt\n          outOfStock\n          localMedian\n          localGap\n          nationalGap\n        }\n        history(fuel: $fuel, days: $days) @include(if: $withHistory) {\n          day\n          price\n        }\n      }\n    }\n  }\n"];

export function graphql(source: string) {
  return (documents as any)[source] ?? {};
}

export type DocumentType<TDocumentNode extends DocumentNode<any, any>> = TDocumentNode extends DocumentNode<  infer TType,  any>  ? TType  : never;