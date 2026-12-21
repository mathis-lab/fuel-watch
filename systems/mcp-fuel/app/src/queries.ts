// Requêtes du serveur MCP sur le schéma de la home (types générés dans src/gql/).
import { graphql } from "./gql/index.js";

export const OverviewQuery = graphql(`
  query McpFuelOverview {
    fuelWatch {
      status {
        lastSnapshotAt
        lastPriceAt
        activeStations
        currentPrices
        firstDay
        historicalPrices
      }
      national {
        fuel
        median
        weekAgoMedian
        stations
      }
    }
  }
`);

export const TrendQuery = graphql(`
  query McpFuelTrend($fuel: Fuel!, $zone: String!, $days: Int!) {
    fuelWatch {
      trend(fuel: $fuel, zone: $zone, days: $days) {
        day
        median
        mean
        d1
        d9
        stations
      }
    }
  }
`);

export const CheapestQuery = graphql(`
  query McpFuelCheapest(
    $fuel: Fuel!
    $latitude: Float!
    $longitude: Float!
    $radiusKm: Float!
    $limit: Int!
  ) {
    fuelWatch {
      cheapestNear(
        fuel: $fuel
        latitude: $latitude
        longitude: $longitude
        radiusKm: $radiusKm
        limit: $limit
      ) {
        stationId
        city
        latitude
        longitude
        roadType
        price
        updatedAt
        distanceKm
        localMedian
        localGap
        nationalGap
      }
    }
  }
`);

export const StationQuery = graphql(`
  query McpFuelStation($id: ID!, $fuel: Fuel! = GAZOLE, $days: Int!, $withHistory: Boolean!) {
    fuelWatch {
      station(id: $id) {
        id
        address
        city
        postcode
        department
        latitude
        longitude
        roadType
        services
        open24h
        prices {
          fuel
          price
          updatedAt
          outOfStock
          localMedian
          localGap
          nationalGap
        }
        history(fuel: $fuel, days: $days) @include(if: $withHistory) {
          day
          price
        }
      }
    }
  }
`);
