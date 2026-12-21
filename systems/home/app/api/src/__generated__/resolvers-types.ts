import type { GraphQLResolveInfo } from 'graphql';
import type { ProjectEntry } from '../content/projects.js';
import type { FuelWatchParent } from '../fuel/resolvers.js';
import type { StationRow } from '../fuel/db.js';
import type { LegidataParent } from '../legidata/resolvers.js';
import type { ResolverContext } from '../context.js';
export type Maybe<T> = T | null;
export type InputMaybe<T> = Maybe<T>;
export type RequireFields<T, K extends keyof T> = Omit<T, K> & { [P in K]-?: NonNullable<T[P]> };
/** All built-in and custom scalars, mapped to their actual values */
export type Scalars = {
  ID: { input: string; output: string; }
  String: { input: string; output: string; }
  Boolean: { input: boolean; output: boolean; }
  Int: { input: number; output: number; }
  Float: { input: number; output: number; }
};

export type Agent = {
  __typename?: 'Agent';
  /** Le service répond et a sa clé API : le chat peut poser des questions. */
  available: Scalars['Boolean']['output'];
  /** Modèle Claude utilisé. */
  model?: Maybe<Scalars['String']['output']>;
};

/** Fin de la réponse : raison, coût et tokens. */
export type AgentDone = {
  __typename?: 'AgentDone';
  cacheReadTokens: Scalars['Int']['output'];
  cacheWriteTokens: Scalars['Int']['output'];
  /** Coût de la question en dollars (grille publique de l'API Claude). */
  costUsd: Scalars['Float']['output'];
  inputTokens: Scalars['Int']['output'];
  model: Scalars['String']['output'];
  outputTokens: Scalars['Int']['output'];
  /** Appels au modèle, boucle d'outils comprise. */
  steps: Scalars['Int']['output'];
  stopReason: AgentStopReason;
};

/** L'agent n'a pas pu répondre (ou plus de question possible pour l'instant). */
export type AgentError = {
  __typename?: 'AgentError';
  message: Scalars['String']['output'];
  /** Réessayer plus tard a un sens (budget, limite de débit, panne passagère). */
  retryable: Scalars['Boolean']['output'];
};

export type AgentEvent = AgentDone | AgentError | AgentText | AgentToolCall | AgentToolResult | AgentWarning;

/** Pourquoi la réponse s'est arrêtée : END_TURN quand elle est complète, un plafond sinon. */
export type AgentStopReason =
  | 'ABORTED'
  | 'END_TURN'
  | 'MAX_STEPS'
  | 'MAX_TOKENS'
  | 'OTHER'
  | 'QUESTION_BUDGET'
  | 'REFUSAL';

/** Un morceau de la réponse, à mettre bout à bout. */
export type AgentText = {
  __typename?: 'AgentText';
  delta: Scalars['String']['output'];
};

/** Un outil MCP appelé par l'agent. */
export type AgentToolCall = {
  __typename?: 'AgentToolCall';
  id: Scalars['ID']['output'];
  /** Arguments de l'appel, en JSON. */
  input: Scalars['String']['output'];
  name: Scalars['String']['output'];
};

/** Résultat d'un outil MCP (tronqué à 4 000 caractères). */
export type AgentToolResult = {
  __typename?: 'AgentToolResult';
  content: Scalars['String']['output'];
  id: Scalars['ID']['output'];
  isError: Scalars['Boolean']['output'];
  name: Scalars['String']['output'];
};

/** Les outils d'un serveur MCP sont indisponibles pour cette question. */
export type AgentWarning = {
  __typename?: 'AgentWarning';
  message: Scalars['String']['output'];
};

export type ChatRole =
  | 'ASSISTANT'
  | 'USER';

/** Échange précédent de la conversation : le client garde l'historique, l'agent ne garde rien. */
export type ChatTurnInput = {
  role: ChatRole;
  text: Scalars['String']['input'];
};

/** Erreur absolue moyenne (€/l) au backtest, pour un horizon. */
export type ForecastBacktest = {
  __typename?: 'ForecastBacktest';
  horizon: Scalars['Int']['output'];
  /** LightGBM, qu'il soit servi ou non. */
  lightgbmMae: Scalars['Float']['output'];
  naiveMae: Scalars['Float']['output'];
  samples: Scalars['Int']['output'];
};

export type ForecastPoint = {
  __typename?: 'ForecastPoint';
  day: Scalars['String']['output'];
  horizon: Scalars['Int']['output'];
  /** Prévision du modèle naïf : le prix du jour d'origine. */
  naive: Scalars['Float']['output'];
  p10: Scalars['Float']['output'];
  p90: Scalars['Float']['output'];
  /** Prévision servie, et bornes de l'intervalle à 80 % (erreurs du backtest). */
  value: Scalars['Float']['output'];
};

/** Carburant publié par l'open data prix-carburants. */
export type Fuel =
  | 'E10'
  | 'E85'
  | 'GAZOLE'
  | 'GPLC'
  | 'SP95'
  | 'SP98';

/** Prix d'un jour dans une zone (France ou département). */
export type FuelDay = {
  __typename?: 'FuelDay';
  /** Décile 1 : 10 % des stations sont moins chères. */
  d1: Scalars['Float']['output'];
  /** Décile 9 : 10 % des stations sont plus chères. */
  d9: Scalars['Float']['output'];
  day: Scalars['String']['output'];
  mean: Scalars['Float']['output'];
  median: Scalars['Float']['output'];
  stations: Scalars['Int']['output'];
};

/** Prévision J+1..J+7 d'un carburant depuis le dernier jour complet. */
export type FuelForecast = {
  __typename?: 'FuelForecast';
  /** Backtest de la version servie, sur l'année écoulée. */
  backtest: Array<ForecastBacktest>;
  fuel: Fuel;
  /** Modèle servi pour ce carburant : `lightgbm`, ou `naif` (prix du jour reconduit) quand il gagne au backtest. */
  model: Scalars['String']['output'];
  /** Dernier jour connu (horizon 1 = le lendemain). */
  origin: Scalars['String']['output'];
  points: Array<ForecastPoint>;
  /** Version du modèle dans le registre MLflow. */
  version: Scalars['String']['output'];
};

/** Prix médian national d'un carburant, maintenant et il y a 7 jours. */
export type FuelNational = {
  __typename?: 'FuelNational';
  fuel: Fuel;
  median?: Maybe<Scalars['Float']['output']>;
  stations: Scalars['Int']['output'];
  weekAgoMedian?: Maybe<Scalars['Float']['output']>;
};

export type FuelPoint = {
  __typename?: 'FuelPoint';
  day: Scalars['String']['output'];
  price: Scalars['Float']['output'];
};

/** Fraîcheur du pipeline : chiffres live de la carte Fuel Watch. */
export type FuelStatus = {
  __typename?: 'FuelStatus';
  /** Stations ayant un prix en vigueur (moins de 7 jours). */
  activeStations: Scalars['Int']['output'];
  /** Prix en vigueur, tous carburants. */
  currentPrices: Scalars['Int']['output'];
  /** Premier jour de l'historique. */
  firstDay?: Maybe<Scalars['String']['output']>;
  /** Changements de prix en base depuis 2007 (estimation). */
  historicalPrices: Scalars['Float']['output'];
  /** Dernier changement de prix publié. */
  lastPriceAt?: Maybe<Scalars['String']['output']>;
  /** Dernier flux instantané chargé (toutes les 10 min). */
  lastSnapshotAt?: Maybe<Scalars['String']['output']>;
};

export type FuelWatch = {
  __typename?: 'FuelWatch';
  /** Stations les moins chères autour d'un point (hors ruptures), au plus 50. */
  cheapestNear: Array<StationPrice>;
  /** Dernière prévision J+1..J+7 du prix médian national ; null tant qu'aucune n'est publiée. */
  forecast?: Maybe<FuelForecast>;
  /** Stations d'un rectangle de carte ; au-delà de `limit` (3000 au plus), un échantillon. */
  map: Array<MapPoint>;
  national: Array<FuelNational>;
  station?: Maybe<Station>;
  status: FuelStatus;
  /** Série quotidienne d'une zone : `FR` ou un code de département (`01`, `2A`…). */
  trend: Array<FuelDay>;
};


export type FuelWatchCheapestNearArgs = {
  fuel: Fuel;
  latitude: Scalars['Float']['input'];
  limit?: InputMaybe<Scalars['Int']['input']>;
  longitude: Scalars['Float']['input'];
  radiusKm?: InputMaybe<Scalars['Float']['input']>;
};


export type FuelWatchForecastArgs = {
  fuel: Fuel;
};


export type FuelWatchMapArgs = {
  east: Scalars['Float']['input'];
  fuel: Fuel;
  limit?: InputMaybe<Scalars['Int']['input']>;
  north: Scalars['Float']['input'];
  south: Scalars['Float']['input'];
  west: Scalars['Float']['input'];
};


export type FuelWatchStationArgs = {
  id: Scalars['ID']['input'];
};


export type FuelWatchTrendArgs = {
  days?: InputMaybe<Scalars['Int']['input']>;
  fuel: Fuel;
  zone?: InputMaybe<Scalars['String']['input']>;
};

/** Chiffres live de Legidata. */
export type Legidata = {
  __typename?: 'Legidata';
  amendments: Scalars['Int']['output'];
  /** Amendements par année de dépôt et assemblée, de la plus ancienne à la plus récente. */
  amendmentsByYear: Array<LegidataYear>;
  /** Dossiers législatifs, AN et Sénat fusionnés. */
  dossiers: Scalars['Int']['output'];
  imports: Array<LegidataImport>;
  /** Lois publiées au Journal officiel. */
  laws: Scalars['Int']['output'];
  /** Dossiers par statut, du plus au moins fréquent. */
  statuses: Array<LegidataStatus>;
};

/** Dernier chargement réussi d'une source officielle (an, senat-ameli, dila-legi…). */
export type LegidataImport = {
  __typename?: 'LegidataImport';
  failedRuns: Scalars['Int']['output'];
  /** Instant ISO `AAAA-MM-JJTHH:MM:SSZ`, null si jamais chargée. */
  lastSuccessAt?: Maybe<Scalars['String']['output']>;
  source: Scalars['String']['output'];
};

/** Nombre de dossiers législatifs dans un statut (promulgué, en cours, caduc…). */
export type LegidataStatus = {
  __typename?: 'LegidataStatus';
  count: Scalars['Int']['output'];
  status: Scalars['String']['output'];
};

/** Amendements déposés une année dans une assemblée. */
export type LegidataYear = {
  __typename?: 'LegidataYear';
  adopted: Scalars['Int']['output'];
  /** AN | Sénat */
  chamber: Scalars['String']['output'];
  count: Scalars['Int']['output'];
  year: Scalars['Int']['output'];
};

export type Link = {
  __typename?: 'Link';
  label: Scalars['String']['output'];
  url: Scalars['String']['output'];
};

/** Point d'une carte : le minimum pour dessiner une station. */
export type MapPoint = {
  __typename?: 'MapPoint';
  latitude: Scalars['Float']['output'];
  longitude: Scalars['Float']['output'];
  nationalGap?: Maybe<Scalars['Float']['output']>;
  price: Scalars['Float']['output'];
  stationId: Scalars['ID']['output'];
};

export type Profile = {
  __typename?: 'Profile';
  headline: Scalars['String']['output'];
  /** Profils publics (GitHub, LinkedIn). */
  links: Array<Link>;
  name: Scalars['String']['output'];
  summary: Scalars['String']['output'];
};

export type Project = {
  __typename?: 'Project';
  /** Ce qu'on voit en vrai quand le projet tourne. */
  highlights: Array<Scalars['String']['output']>;
  links: Array<Link>;
  name: Scalars['String']['output'];
  pitch: Scalars['String']['output'];
  /** Domaines mis en avant, du plus fort au plus faible. */
  skills: Array<SkillLevel>;
  slug: Scalars['ID']['output'];
  stack: Array<Scalars['String']['output']>;
  status: ProjectStatus;
  /** Une phrase : ce que le projet montre. */
  tagline: Scalars['String']['output'];
};

/** Où en est un projet. */
export type ProjectStatus =
  /** Le code avance, une partie tourne déjà. */
  | 'EN_CONSTRUCTION'
  /** Tourne et se montre. */
  | 'EN_LIGNE'
  /** Au plan, pas encore commencé. */
  | 'PREVU';

export type Query = {
  __typename?: 'Query';
  /** Agent conversationnel ; null quand il n'est pas branché (AGENT_URL). */
  agent?: Maybe<Agent>;
  /** Dashboard Fuel Watch ; null quand la base n'est pas branchée (Secret absent). */
  fuelWatch?: Maybe<FuelWatch>;
  /** Chiffres live de Legidata ; null quand son API n'est pas configurée (LEGIDATA_API_URL). */
  legidata?: Maybe<Legidata>;
  profile: Profile;
  project?: Maybe<Project>;
  /** Projets dans l'ordre de la home ; `skill` ne garde que ceux qui mettent ce domaine en avant. */
  projects: Array<Project>;
};


export type QueryProjectArgs = {
  slug: Scalars['ID']['input'];
};


export type QueryProjectsArgs = {
  skill?: InputMaybe<Skill>;
};

/** Domaine de compétence que met en avant un projet. */
export type Skill =
  | 'DATA'
  | 'DEV'
  | 'IA'
  | 'INFRA'
  | 'PRODUCT';

export type SkillLevel = {
  __typename?: 'SkillLevel';
  /** Poids du domaine dans le projet, de 1 à 3. */
  level: Scalars['Int']['output'];
  skill: Skill;
};

export type Station = {
  __typename?: 'Station';
  address?: Maybe<Scalars['String']['output']>;
  city?: Maybe<Scalars['String']['output']>;
  department?: Maybe<Scalars['String']['output']>;
  /** Prix en vigueur chaque jour (3 ans au plus), du plus ancien au plus récent. */
  history: Array<FuelPoint>;
  id: Scalars['ID']['output'];
  latitude?: Maybe<Scalars['Float']['output']>;
  longitude?: Maybe<Scalars['Float']['output']>;
  open24h?: Maybe<Scalars['Boolean']['output']>;
  postcode?: Maybe<Scalars['String']['output']>;
  prices: Array<StationPrice>;
  roadType?: Maybe<Scalars['String']['output']>;
  services: Array<Scalars['String']['output']>;
};


export type StationHistoryArgs = {
  days?: InputMaybe<Scalars['Int']['input']>;
  fuel: Fuel;
};

/** Prix en vigueur d'un carburant dans une station. */
export type StationPrice = {
  __typename?: 'StationPrice';
  city?: Maybe<Scalars['String']['output']>;
  /** Distance au point demandé, quand il y en a un. */
  distanceKm?: Maybe<Scalars['Float']['output']>;
  fuel: Fuel;
  latitude?: Maybe<Scalars['Float']['output']>;
  localGap?: Maybe<Scalars['Float']['output']>;
  /** Médiane des stations à moins de 10 km, et l'écart à elle (négatif = moins cher). */
  localMedian?: Maybe<Scalars['Float']['output']>;
  longitude?: Maybe<Scalars['Float']['output']>;
  nationalGap?: Maybe<Scalars['Float']['output']>;
  outOfStock: Scalars['Boolean']['output'];
  price: Scalars['Float']['output'];
  /** autoroute | route */
  roadType?: Maybe<Scalars['String']['output']>;
  stationId: Scalars['ID']['output'];
  updatedAt: Scalars['String']['output'];
};

export type Subscription = {
  __typename?: 'Subscription';
  /** Pose une question à l'agent : la réponse arrive en événements, jusqu'à AgentDone ou AgentError. */
  ask: AgentEvent;
};


export type SubscriptionAskArgs = {
  history?: InputMaybe<Array<ChatTurnInput>>;
  question: Scalars['String']['input'];
};



export type ResolverTypeWrapper<T> = Promise<T> | T;


export type ResolverWithResolve<TResult, TParent, TContext, TArgs> = {
  resolve: ResolverFn<TResult, TParent, TContext, TArgs>;
};
export type Resolver<TResult, TParent = Record<PropertyKey, never>, TContext = Record<PropertyKey, never>, TArgs = Record<PropertyKey, never>> = ResolverFn<TResult, TParent, TContext, TArgs> | ResolverWithResolve<TResult, TParent, TContext, TArgs>;

export type ResolverFn<TResult, TParent, TContext, TArgs> = (
  parent: TParent,
  args: TArgs,
  context: TContext,
  info: GraphQLResolveInfo
) => Promise<TResult> | TResult;

export type SubscriptionSubscribeFn<TResult, TParent, TContext, TArgs> = (
  parent: TParent,
  args: TArgs,
  context: TContext,
  info: GraphQLResolveInfo
) => AsyncIterable<TResult> | Promise<AsyncIterable<TResult>>;

export type SubscriptionResolveFn<TResult, TParent, TContext, TArgs> = (
  parent: TParent,
  args: TArgs,
  context: TContext,
  info: GraphQLResolveInfo
) => TResult | Promise<TResult>;

export interface SubscriptionSubscriberObject<TResult, TKey extends string, TParent, TContext, TArgs> {
  subscribe: SubscriptionSubscribeFn<{ [key in TKey]: TResult }, TParent, TContext, TArgs>;
  resolve?: SubscriptionResolveFn<TResult, { [key in TKey]: TResult }, TContext, TArgs>;
}

export interface SubscriptionResolverObject<TResult, TParent, TContext, TArgs> {
  subscribe: SubscriptionSubscribeFn<any, TParent, TContext, TArgs>;
  resolve: SubscriptionResolveFn<TResult, any, TContext, TArgs>;
}

export type SubscriptionObject<TResult, TKey extends string, TParent, TContext, TArgs> =
  | SubscriptionSubscriberObject<TResult, TKey, TParent, TContext, TArgs>
  | SubscriptionResolverObject<TResult, TParent, TContext, TArgs>;

export type SubscriptionResolver<TResult, TKey extends string, TParent = Record<PropertyKey, never>, TContext = Record<PropertyKey, never>, TArgs = Record<PropertyKey, never>> =
  | ((...args: any[]) => SubscriptionObject<TResult, TKey, TParent, TContext, TArgs>)
  | SubscriptionObject<TResult, TKey, TParent, TContext, TArgs>;

export type TypeResolveFn<TTypes, TParent = Record<PropertyKey, never>, TContext = Record<PropertyKey, never>> = (
  parent: TParent,
  context: TContext,
  info: GraphQLResolveInfo
) => Maybe<TTypes> | Promise<Maybe<TTypes>>;

export type IsTypeOfResolverFn<T = Record<PropertyKey, never>, TContext = Record<PropertyKey, never>> = (obj: T, context: TContext, info: GraphQLResolveInfo) => boolean | Promise<boolean>;

export type NextResolverFn<T> = () => Promise<T>;

export type DirectiveResolverFn<TResult = Record<PropertyKey, never>, TParent = Record<PropertyKey, never>, TContext = Record<PropertyKey, never>, TArgs = Record<PropertyKey, never>> = (
  next: NextResolverFn<TResult>,
  parent: TParent,
  args: TArgs,
  context: TContext,
  info: GraphQLResolveInfo
) => TResult | Promise<TResult>;



/** Mapping of union types */
export type ResolversUnionTypes<_RefType extends Record<string, unknown>> = {
  AgentEvent:
    | ( AgentDone )
    | ( AgentError )
    | ( AgentText )
    | ( AgentToolCall )
    | ( AgentToolResult )
    | ( AgentWarning )
  ;
};


/** Mapping between all available schema types and the resolvers types */
export type ResolversTypes = {
  Agent: ResolverTypeWrapper<Agent>;
  AgentDone: ResolverTypeWrapper<AgentDone>;
  AgentError: ResolverTypeWrapper<AgentError>;
  AgentEvent: ResolverTypeWrapper<ResolversUnionTypes<ResolversTypes>['AgentEvent']>;
  AgentStopReason: AgentStopReason;
  AgentText: ResolverTypeWrapper<AgentText>;
  AgentToolCall: ResolverTypeWrapper<AgentToolCall>;
  AgentToolResult: ResolverTypeWrapper<AgentToolResult>;
  AgentWarning: ResolverTypeWrapper<AgentWarning>;
  Boolean: ResolverTypeWrapper<Scalars['Boolean']['output']>;
  ChatRole: ChatRole;
  ChatTurnInput: ChatTurnInput;
  Float: ResolverTypeWrapper<Scalars['Float']['output']>;
  ForecastBacktest: ResolverTypeWrapper<ForecastBacktest>;
  ForecastPoint: ResolverTypeWrapper<ForecastPoint>;
  Fuel: Fuel;
  FuelDay: ResolverTypeWrapper<FuelDay>;
  FuelForecast: ResolverTypeWrapper<FuelForecast>;
  FuelNational: ResolverTypeWrapper<FuelNational>;
  FuelPoint: ResolverTypeWrapper<FuelPoint>;
  FuelStatus: ResolverTypeWrapper<FuelStatus>;
  FuelWatch: ResolverTypeWrapper<FuelWatchParent>;
  ID: ResolverTypeWrapper<Scalars['ID']['output']>;
  Int: ResolverTypeWrapper<Scalars['Int']['output']>;
  Legidata: ResolverTypeWrapper<LegidataParent>;
  LegidataImport: ResolverTypeWrapper<LegidataImport>;
  LegidataStatus: ResolverTypeWrapper<LegidataStatus>;
  LegidataYear: ResolverTypeWrapper<LegidataYear>;
  Link: ResolverTypeWrapper<Link>;
  MapPoint: ResolverTypeWrapper<MapPoint>;
  Profile: ResolverTypeWrapper<Profile>;
  Project: ResolverTypeWrapper<ProjectEntry>;
  ProjectStatus: ProjectStatus;
  Query: ResolverTypeWrapper<Record<PropertyKey, never>>;
  Skill: Skill;
  SkillLevel: ResolverTypeWrapper<SkillLevel>;
  Station: ResolverTypeWrapper<StationRow>;
  StationPrice: ResolverTypeWrapper<StationPrice>;
  String: ResolverTypeWrapper<Scalars['String']['output']>;
  Subscription: ResolverTypeWrapper<Record<PropertyKey, never>>;
};

/** Mapping between all available schema types and the resolvers parents */
export type ResolversParentTypes = {
  Agent: Agent;
  AgentDone: AgentDone;
  AgentError: AgentError;
  AgentEvent: ResolversUnionTypes<ResolversParentTypes>['AgentEvent'];
  AgentText: AgentText;
  AgentToolCall: AgentToolCall;
  AgentToolResult: AgentToolResult;
  AgentWarning: AgentWarning;
  Boolean: Scalars['Boolean']['output'];
  ChatTurnInput: ChatTurnInput;
  Float: Scalars['Float']['output'];
  ForecastBacktest: ForecastBacktest;
  ForecastPoint: ForecastPoint;
  FuelDay: FuelDay;
  FuelForecast: FuelForecast;
  FuelNational: FuelNational;
  FuelPoint: FuelPoint;
  FuelStatus: FuelStatus;
  FuelWatch: FuelWatchParent;
  ID: Scalars['ID']['output'];
  Int: Scalars['Int']['output'];
  Legidata: LegidataParent;
  LegidataImport: LegidataImport;
  LegidataStatus: LegidataStatus;
  LegidataYear: LegidataYear;
  Link: Link;
  MapPoint: MapPoint;
  Profile: Profile;
  Project: ProjectEntry;
  Query: Record<PropertyKey, never>;
  SkillLevel: SkillLevel;
  Station: StationRow;
  StationPrice: StationPrice;
  String: Scalars['String']['output'];
  Subscription: Record<PropertyKey, never>;
};

export type AgentResolvers<ContextType = ResolverContext, ParentType extends ResolversParentTypes['Agent'] = ResolversParentTypes['Agent']> = {
  available?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType>;
  model?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
};

export type AgentDoneResolvers<ContextType = ResolverContext, ParentType extends ResolversParentTypes['AgentDone'] = ResolversParentTypes['AgentDone']> = {
  cacheReadTokens?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  cacheWriteTokens?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  costUsd?: Resolver<ResolversTypes['Float'], ParentType, ContextType>;
  inputTokens?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  model?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  outputTokens?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  steps?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  stopReason?: Resolver<ResolversTypes['AgentStopReason'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
};

export type AgentErrorResolvers<ContextType = ResolverContext, ParentType extends ResolversParentTypes['AgentError'] = ResolversParentTypes['AgentError']> = {
  message?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  retryable?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
};

export type AgentEventResolvers<ContextType = ResolverContext, ParentType extends ResolversParentTypes['AgentEvent'] = ResolversParentTypes['AgentEvent']> = {
  __resolveType: TypeResolveFn<'AgentDone' | 'AgentError' | 'AgentText' | 'AgentToolCall' | 'AgentToolResult' | 'AgentWarning', ParentType, ContextType>;
};

export type AgentTextResolvers<ContextType = ResolverContext, ParentType extends ResolversParentTypes['AgentText'] = ResolversParentTypes['AgentText']> = {
  delta?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
};

export type AgentToolCallResolvers<ContextType = ResolverContext, ParentType extends ResolversParentTypes['AgentToolCall'] = ResolversParentTypes['AgentToolCall']> = {
  id?: Resolver<ResolversTypes['ID'], ParentType, ContextType>;
  input?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  name?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
};

export type AgentToolResultResolvers<ContextType = ResolverContext, ParentType extends ResolversParentTypes['AgentToolResult'] = ResolversParentTypes['AgentToolResult']> = {
  content?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  id?: Resolver<ResolversTypes['ID'], ParentType, ContextType>;
  isError?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType>;
  name?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
};

export type AgentWarningResolvers<ContextType = ResolverContext, ParentType extends ResolversParentTypes['AgentWarning'] = ResolversParentTypes['AgentWarning']> = {
  message?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
};

export type ForecastBacktestResolvers<ContextType = ResolverContext, ParentType extends ResolversParentTypes['ForecastBacktest'] = ResolversParentTypes['ForecastBacktest']> = {
  horizon?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  lightgbmMae?: Resolver<ResolversTypes['Float'], ParentType, ContextType>;
  naiveMae?: Resolver<ResolversTypes['Float'], ParentType, ContextType>;
  samples?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
};

export type ForecastPointResolvers<ContextType = ResolverContext, ParentType extends ResolversParentTypes['ForecastPoint'] = ResolversParentTypes['ForecastPoint']> = {
  day?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  horizon?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  naive?: Resolver<ResolversTypes['Float'], ParentType, ContextType>;
  p10?: Resolver<ResolversTypes['Float'], ParentType, ContextType>;
  p90?: Resolver<ResolversTypes['Float'], ParentType, ContextType>;
  value?: Resolver<ResolversTypes['Float'], ParentType, ContextType>;
};

export type FuelDayResolvers<ContextType = ResolverContext, ParentType extends ResolversParentTypes['FuelDay'] = ResolversParentTypes['FuelDay']> = {
  d1?: Resolver<ResolversTypes['Float'], ParentType, ContextType>;
  d9?: Resolver<ResolversTypes['Float'], ParentType, ContextType>;
  day?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  mean?: Resolver<ResolversTypes['Float'], ParentType, ContextType>;
  median?: Resolver<ResolversTypes['Float'], ParentType, ContextType>;
  stations?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
};

export type FuelForecastResolvers<ContextType = ResolverContext, ParentType extends ResolversParentTypes['FuelForecast'] = ResolversParentTypes['FuelForecast']> = {
  backtest?: Resolver<Array<ResolversTypes['ForecastBacktest']>, ParentType, ContextType>;
  fuel?: Resolver<ResolversTypes['Fuel'], ParentType, ContextType>;
  model?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  origin?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  points?: Resolver<Array<ResolversTypes['ForecastPoint']>, ParentType, ContextType>;
  version?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
};

export type FuelNationalResolvers<ContextType = ResolverContext, ParentType extends ResolversParentTypes['FuelNational'] = ResolversParentTypes['FuelNational']> = {
  fuel?: Resolver<ResolversTypes['Fuel'], ParentType, ContextType>;
  median?: Resolver<Maybe<ResolversTypes['Float']>, ParentType, ContextType>;
  stations?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  weekAgoMedian?: Resolver<Maybe<ResolversTypes['Float']>, ParentType, ContextType>;
};

export type FuelPointResolvers<ContextType = ResolverContext, ParentType extends ResolversParentTypes['FuelPoint'] = ResolversParentTypes['FuelPoint']> = {
  day?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  price?: Resolver<ResolversTypes['Float'], ParentType, ContextType>;
};

export type FuelStatusResolvers<ContextType = ResolverContext, ParentType extends ResolversParentTypes['FuelStatus'] = ResolversParentTypes['FuelStatus']> = {
  activeStations?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  currentPrices?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  firstDay?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  historicalPrices?: Resolver<ResolversTypes['Float'], ParentType, ContextType>;
  lastPriceAt?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  lastSnapshotAt?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
};

export type FuelWatchResolvers<ContextType = ResolverContext, ParentType extends ResolversParentTypes['FuelWatch'] = ResolversParentTypes['FuelWatch']> = {
  cheapestNear?: Resolver<Array<ResolversTypes['StationPrice']>, ParentType, ContextType, RequireFields<FuelWatchCheapestNearArgs, 'fuel' | 'latitude' | 'limit' | 'longitude' | 'radiusKm'>>;
  forecast?: Resolver<Maybe<ResolversTypes['FuelForecast']>, ParentType, ContextType, RequireFields<FuelWatchForecastArgs, 'fuel'>>;
  map?: Resolver<Array<ResolversTypes['MapPoint']>, ParentType, ContextType, RequireFields<FuelWatchMapArgs, 'east' | 'fuel' | 'limit' | 'north' | 'south' | 'west'>>;
  national?: Resolver<Array<ResolversTypes['FuelNational']>, ParentType, ContextType>;
  station?: Resolver<Maybe<ResolversTypes['Station']>, ParentType, ContextType, RequireFields<FuelWatchStationArgs, 'id'>>;
  status?: Resolver<ResolversTypes['FuelStatus'], ParentType, ContextType>;
  trend?: Resolver<Array<ResolversTypes['FuelDay']>, ParentType, ContextType, RequireFields<FuelWatchTrendArgs, 'days' | 'fuel' | 'zone'>>;
};

export type LegidataResolvers<ContextType = ResolverContext, ParentType extends ResolversParentTypes['Legidata'] = ResolversParentTypes['Legidata']> = {
  amendments?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  amendmentsByYear?: Resolver<Array<ResolversTypes['LegidataYear']>, ParentType, ContextType>;
  dossiers?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  imports?: Resolver<Array<ResolversTypes['LegidataImport']>, ParentType, ContextType>;
  laws?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  statuses?: Resolver<Array<ResolversTypes['LegidataStatus']>, ParentType, ContextType>;
};

export type LegidataImportResolvers<ContextType = ResolverContext, ParentType extends ResolversParentTypes['LegidataImport'] = ResolversParentTypes['LegidataImport']> = {
  failedRuns?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  lastSuccessAt?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  source?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
};

export type LegidataStatusResolvers<ContextType = ResolverContext, ParentType extends ResolversParentTypes['LegidataStatus'] = ResolversParentTypes['LegidataStatus']> = {
  count?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  status?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
};

export type LegidataYearResolvers<ContextType = ResolverContext, ParentType extends ResolversParentTypes['LegidataYear'] = ResolversParentTypes['LegidataYear']> = {
  adopted?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  chamber?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  count?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  year?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
};

export type LinkResolvers<ContextType = ResolverContext, ParentType extends ResolversParentTypes['Link'] = ResolversParentTypes['Link']> = {
  label?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  url?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
};

export type MapPointResolvers<ContextType = ResolverContext, ParentType extends ResolversParentTypes['MapPoint'] = ResolversParentTypes['MapPoint']> = {
  latitude?: Resolver<ResolversTypes['Float'], ParentType, ContextType>;
  longitude?: Resolver<ResolversTypes['Float'], ParentType, ContextType>;
  nationalGap?: Resolver<Maybe<ResolversTypes['Float']>, ParentType, ContextType>;
  price?: Resolver<ResolversTypes['Float'], ParentType, ContextType>;
  stationId?: Resolver<ResolversTypes['ID'], ParentType, ContextType>;
};

export type ProfileResolvers<ContextType = ResolverContext, ParentType extends ResolversParentTypes['Profile'] = ResolversParentTypes['Profile']> = {
  headline?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  links?: Resolver<Array<ResolversTypes['Link']>, ParentType, ContextType>;
  name?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  summary?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
};

export type ProjectResolvers<ContextType = ResolverContext, ParentType extends ResolversParentTypes['Project'] = ResolversParentTypes['Project']> = {
  highlights?: Resolver<Array<ResolversTypes['String']>, ParentType, ContextType>;
  links?: Resolver<Array<ResolversTypes['Link']>, ParentType, ContextType>;
  name?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  pitch?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  skills?: Resolver<Array<ResolversTypes['SkillLevel']>, ParentType, ContextType>;
  slug?: Resolver<ResolversTypes['ID'], ParentType, ContextType>;
  stack?: Resolver<Array<ResolversTypes['String']>, ParentType, ContextType>;
  status?: Resolver<ResolversTypes['ProjectStatus'], ParentType, ContextType>;
  tagline?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
};

export type QueryResolvers<ContextType = ResolverContext, ParentType extends ResolversParentTypes['Query'] = ResolversParentTypes['Query']> = {
  agent?: Resolver<Maybe<ResolversTypes['Agent']>, ParentType, ContextType>;
  fuelWatch?: Resolver<Maybe<ResolversTypes['FuelWatch']>, ParentType, ContextType>;
  legidata?: Resolver<Maybe<ResolversTypes['Legidata']>, ParentType, ContextType>;
  profile?: Resolver<ResolversTypes['Profile'], ParentType, ContextType>;
  project?: Resolver<Maybe<ResolversTypes['Project']>, ParentType, ContextType, RequireFields<QueryProjectArgs, 'slug'>>;
  projects?: Resolver<Array<ResolversTypes['Project']>, ParentType, ContextType, Partial<QueryProjectsArgs>>;
};

export type SkillLevelResolvers<ContextType = ResolverContext, ParentType extends ResolversParentTypes['SkillLevel'] = ResolversParentTypes['SkillLevel']> = {
  level?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  skill?: Resolver<ResolversTypes['Skill'], ParentType, ContextType>;
};

export type StationResolvers<ContextType = ResolverContext, ParentType extends ResolversParentTypes['Station'] = ResolversParentTypes['Station']> = {
  address?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  city?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  department?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  history?: Resolver<Array<ResolversTypes['FuelPoint']>, ParentType, ContextType, RequireFields<StationHistoryArgs, 'days' | 'fuel'>>;
  id?: Resolver<ResolversTypes['ID'], ParentType, ContextType>;
  latitude?: Resolver<Maybe<ResolversTypes['Float']>, ParentType, ContextType>;
  longitude?: Resolver<Maybe<ResolversTypes['Float']>, ParentType, ContextType>;
  open24h?: Resolver<Maybe<ResolversTypes['Boolean']>, ParentType, ContextType>;
  postcode?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  prices?: Resolver<Array<ResolversTypes['StationPrice']>, ParentType, ContextType>;
  roadType?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  services?: Resolver<Array<ResolversTypes['String']>, ParentType, ContextType>;
};

export type StationPriceResolvers<ContextType = ResolverContext, ParentType extends ResolversParentTypes['StationPrice'] = ResolversParentTypes['StationPrice']> = {
  city?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  distanceKm?: Resolver<Maybe<ResolversTypes['Float']>, ParentType, ContextType>;
  fuel?: Resolver<ResolversTypes['Fuel'], ParentType, ContextType>;
  latitude?: Resolver<Maybe<ResolversTypes['Float']>, ParentType, ContextType>;
  localGap?: Resolver<Maybe<ResolversTypes['Float']>, ParentType, ContextType>;
  localMedian?: Resolver<Maybe<ResolversTypes['Float']>, ParentType, ContextType>;
  longitude?: Resolver<Maybe<ResolversTypes['Float']>, ParentType, ContextType>;
  nationalGap?: Resolver<Maybe<ResolversTypes['Float']>, ParentType, ContextType>;
  outOfStock?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType>;
  price?: Resolver<ResolversTypes['Float'], ParentType, ContextType>;
  roadType?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  stationId?: Resolver<ResolversTypes['ID'], ParentType, ContextType>;
  updatedAt?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
};

export type SubscriptionResolvers<ContextType = ResolverContext, ParentType extends ResolversParentTypes['Subscription'] = ResolversParentTypes['Subscription']> = {
  ask?: SubscriptionResolver<ResolversTypes['AgentEvent'], "ask", ParentType, ContextType, RequireFields<SubscriptionAskArgs, 'question'>>;
};

export type Resolvers<ContextType = ResolverContext> = {
  Agent?: AgentResolvers<ContextType>;
  AgentDone?: AgentDoneResolvers<ContextType>;
  AgentError?: AgentErrorResolvers<ContextType>;
  AgentEvent?: AgentEventResolvers<ContextType>;
  AgentText?: AgentTextResolvers<ContextType>;
  AgentToolCall?: AgentToolCallResolvers<ContextType>;
  AgentToolResult?: AgentToolResultResolvers<ContextType>;
  AgentWarning?: AgentWarningResolvers<ContextType>;
  ForecastBacktest?: ForecastBacktestResolvers<ContextType>;
  ForecastPoint?: ForecastPointResolvers<ContextType>;
  FuelDay?: FuelDayResolvers<ContextType>;
  FuelForecast?: FuelForecastResolvers<ContextType>;
  FuelNational?: FuelNationalResolvers<ContextType>;
  FuelPoint?: FuelPointResolvers<ContextType>;
  FuelStatus?: FuelStatusResolvers<ContextType>;
  FuelWatch?: FuelWatchResolvers<ContextType>;
  Legidata?: LegidataResolvers<ContextType>;
  LegidataImport?: LegidataImportResolvers<ContextType>;
  LegidataStatus?: LegidataStatusResolvers<ContextType>;
  LegidataYear?: LegidataYearResolvers<ContextType>;
  Link?: LinkResolvers<ContextType>;
  MapPoint?: MapPointResolvers<ContextType>;
  Profile?: ProfileResolvers<ContextType>;
  Project?: ProjectResolvers<ContextType>;
  Query?: QueryResolvers<ContextType>;
  SkillLevel?: SkillLevelResolvers<ContextType>;
  Station?: StationResolvers<ContextType>;
  StationPrice?: StationPriceResolvers<ContextType>;
  Subscription?: SubscriptionResolvers<ContextType>;
};

