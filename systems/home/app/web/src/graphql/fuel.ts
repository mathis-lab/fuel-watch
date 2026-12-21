import { graphql } from "@/gql";

export const FuelOverviewQuery = graphql(`
  query FuelOverview($fuel: Fuel!, $days: Int!) {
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
      trend(fuel: $fuel, days: $days) {
        day
        median
        mean
        d1
        d9
        stations
      }
      forecast(fuel: $fuel) {
        origin
        model
        version
        points {
          horizon
          day
          value
          p10
          p90
          naive
        }
        backtest {
          horizon
          samples
          lightgbmMae
          naiveMae
        }
      }
    }
  }
`);

export const FuelMapQuery = graphql(`
  query FuelMap($fuel: Fuel!, $south: Float!, $west: Float!, $north: Float!, $east: Float!) {
    fuelWatch {
      map(fuel: $fuel, south: $south, west: $west, north: $north, east: $east) {
        stationId
        latitude
        longitude
        price
        nationalGap
      }
    }
  }
`);

export const FuelNearQuery = graphql(`
  query FuelNear($fuel: Fuel!, $latitude: Float!, $longitude: Float!) {
    fuelWatch {
      cheapestNear(fuel: $fuel, latitude: $latitude, longitude: $longitude, limit: 8) {
        stationId
        city
        roadType
        price
        updatedAt
        distanceKm
        localGap
      }
    }
  }
`);

export const FuelStationQuery = graphql(`
  query FuelStation($id: ID!, $fuel: Fuel!, $days: Int!) {
    fuelWatch {
      station(id: $id) {
        id
        address
        city
        postcode
        roadType
        open24h
        services
        prices {
          fuel
          price
          updatedAt
          outOfStock
          localMedian
          localGap
        }
        history(fuel: $fuel, days: $days) {
          day
          price
        }
      }
    }
  }
`);
