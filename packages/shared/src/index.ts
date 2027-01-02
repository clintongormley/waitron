export { guestEmailIssue, type CollectionCancellation } from "./guest-email.js";
export { makeBrowserUuid } from "./browser-uuid.js";
export { isDashboardAssetPath, isDashboardPath } from "./app-surfaces.js";
// Excluded from coverage by path in vitest.config.ts: @vitest/coverage-v8 has reported phantom
// uncovered entries for this barrel on some runs and not others, and an in-file `v8 ignore file`
// did not reliably suppress them.
export { AppError, hasCode, isAppError } from "./errors.js";
export {
  DEFAULT_SERIES_CODES,
  lettersFault,
  prefixOf,
  seriesCodesFor,
  seriesCodesWith,
  tidyLetters,
  type HeldCodes,
  type SeriesCodes,
} from "./series-codes.js";
export { shortNodeId } from "./short-node-id.js";
export { decodeMasterKeyCode, encodeMasterKeyCode, keySymbols } from "./master-key-code.js";
export type { ErrorCode, ErrorParams } from "./errors.js";
export type {
  Branded,
  DeviceId,
  FiscalRecordId,
  NodeId,
  SaleId,
  SaleLineId,
  SeriesId,
  TenderId,
  WorkingOrderId,
  WorkingOrderLineId,
} from "./ids.js";
export {
  deviceId,
  fiscalRecordId,
  isUuid,
  newRowId,
  nodeId,
  normaliseUuid,
  saleId,
  saleLineId,
  seriesId,
  tenderId,
  workingOrderId,
  workingOrderLineId,
} from "./ids.js";
export {
  backupOrigin,
  deviceOrigin,
  INCIDENT_SOURCES,
  isSaleOrigin,
  jobOrigin,
  readIncidentOrigin,
  readOrigin,
  readSaleOrigin,
  SALE_SOURCES,
  SOURCES,
} from "./origin.js";
export type {
  BackupOrigin,
  DeviceOrigin,
  IncidentOrigin,
  IncidentSource,
  JobOrigin,
  OrderOrigin,
  JobSource,
  Origin,
  SaleOrigin,
  SaleSource,
  Source,
} from "./origin.js";
export { centsToDecimal, decimalToCents, rawCentsToDecimal, stringToCents } from "./cents.js";
export {
  currencySymbol,
  formatMoney,
  formatWholeEuros,
  type CurrencySymbol,
} from "./money-format.js";
export { formatBytes } from "./bytes-format.js";
export {
  BANK_NAME_MAX_LENGTH,
  bankNameProblem,
  formatIban,
  ibanGroups,
  ibanProblem,
  ibanShapeProblem,
  maskIban,
  normalizeIban,
  type IbanProblem,
} from "./iban.js";
export { formatDecimalNumber, moneySpacing, numberFormat } from "./number-format.js";
export { skippedTimeText } from "./i18n/skipped-time.js";
export { formatRelativeTime } from "./i18n/relative-time-format.js";
export { formatPercent } from "./percent-format.js";
export { guestTipAmount, guestTipOptions, type GuestTipOption } from "./guest-tip.js";
export { agreedTipLeft, agreedTipShare } from "./agreed-tip.js";
export { DEFAULT_TIP_RATES, parseSuggestedTipRates } from "./suggested-tip-rates.js";
export { formatAgo, formatDayLength, formatDuration, formatElapsedAgo } from "./duration-format.js";
export {
  browserTimeZone,
  calendarDateKey,
  formatAbsoluteDate,
  formatAbsoluteTime,
  formatBusinessDate,
  formatCalendarCellParts,
  formatDayNumber,
  formatMonthName,
  formatSpokenDate,
  formatWeekday,
  formatChangeoverMoment,
  formatClockTime,
  formatDateRange,
  formatDayAndMonth,
  formatLogTimestamp,
  formatMonthInSentence,
  formatMonthTitle,
  formatNumericMinute,
  formatRecentDate,
  formatRecentMinute,
  formatRelativeDay,
  formatTimeRange,
  keepTimesTogether,
  formatUpcomingDay,
  formatUpcomingMinute,
  formatWeekdayDate,
  formatZoneName,
  TIME_RANGE_SEPARATOR,
  subscribeLocalDay,
} from "./date-time.js";
export {
  JOIN_SIDES,
  NEW_TABLE_SIZE,
  freeSide,
  groupJoinStep,
  groupStep,
  heldStep,
  joinSide,
  touchingPlace,
  type JoinPlace,
  type JoinSide,
} from "./floor-join.js";
export { OLD_INVOICE_NUMBER_MAX } from "./copied-bill.js";
export {
  bookingPartyName,
  cutWhole,
  normalisePartyName,
  PARTY_NAME_MAX,
  partyDisplayName,
  partyReceiptLabel,
  partyTablesName,
  TABLE_SEPARATOR,
} from "./party-name.js";
export {
  isShortNameShaped,
  proposeShortName,
  refusesShortNamePlus,
  SHORT_NAME_MAX,
  shortNameKey,
  shortNameLength,
} from "./table-short-name.js";
export { foldForUniqueness } from "./fold-for-uniqueness.js";
export {
  basisPointsToDecimal,
  decimalToBasisPoints,
  decimalToThousandths,
  MAX_QUANTITY_INTEGER_DIGITS,
  MAX_RATE_INTEGER_DIGITS,
  QUANTITY_SCALE,
  RATE_SCALE,
  rawBasisPointsToDecimal,
  rawThousandthsToDecimal,
  stringToBasisPoints,
  stringToThousandths,
  thousandthsToDecimal,
} from "./scales.js";
export type { Decimal } from "./money.js";
export { cancelRefundShare, rowCancelRefund } from "./cancel-refund-share.js";
export { shareByWeight } from "./share-by-weight.js";
export { equalShare, equalShares } from "./equal-share.js";
export {
  addDecimal,
  compareDecimal,
  decimal,
  divideDecimal,
  grossOf,
  isZeroDecimal,
  MAX_MONEY_INTEGER_DIGITS,
  MONEY_SCALE,
  multiplyDecimal,
  negateDecimal,
  percentOf,
  subtractDecimal,
  sumDecimals,
  toScale,
} from "./money.js";
export {
  SUPPORTED_LOCALES,
  SUPPORTED_LOCALE_CODES,
  FALLBACK_LOCALE,
  isSupportedLocale,
  assertSupportedLocale,
  resolveActiveLocale,
} from "./locales.js";
export type { SupportedLocale } from "./locales.js";
export { catalanPrefix } from "./i18n/catalan-mail.js";
export { OUTPUT_LANGUAGES, isOutputLanguage, outputLanguage } from "./output-language.js";
export type { OutputLanguage, RegionalOutputLanguage } from "./output-language.js";
export {
  contentLanguageCode,
  offeredReceiptLanguages,
  contentLanguageTag,
  normalizeOptionalTranslations,
  contentLanguageDisplayName,
  isRegionalContentLanguage,
  mainContentLanguages,
  sameContentLanguages,
  wordingLanguage,
  contentLanguageChoices,
  languageDisplayName,
  resolveContentText,
  resolveEnabledContentText,
  resolveSnapshotText,
} from "./content-languages.js";
export type {
  ContentLanguageRules,
  ContentLanguagePresentation,
  ContentLanguages,
} from "./content-languages.js";
export { capitaliseFirst } from "./capitalise.js";
export { groupedJoinCode } from "./join-code.js";
export {
  conjunctionList,
  conjunctionListParts,
  disjunctionList,
  partList,
  safeModeParts,
  type SafeModePart,
} from "./list.js";
export {
  BAND_RANK,
  DEFAULT_READY_WARNING_AFTER_MINUTES,
  DEFAULT_STATION_THRESHOLDS,
  classifyBand,
  worstBand,
} from "./timing.js";
export type { StationThresholds, StationTiming, TimingBand } from "./timing.js";
export type { KitchenSignal, ReadyAtStation, TableSignal } from "./table-signals.js";
export {
  NO_ORDER_WARN_MINUTES,
  QUIET_WARN_MINUTES,
  type TableWarningMinutes,
} from "./table-signals.js";
export {
  formatNameWithQuantity,
  formatQuantityName,
  perDishExtraPicks,
  perDishOptionQuantity,
  PORTIONS_AT_ONCE,
  guestQuantityLimit,
  quantityLead,
} from "./quantity.js";
export { draftLineMergeKey, normaliseDraftLines } from "./draft-merge.js";
export type { MergeableDraftLine } from "./draft-merge.js";
export { deriveDisplayName } from "./derive-display-name.js";
export { isGuestEmail, isValidEmail } from "./email.js";
export {
  PRIVACY_CONTACT_FIELDS,
  PRIVACY_CONTACT_MAX_LENGTH,
  privacyContactProblem,
  privacyContactValue,
  type PrivacyContactField,
  type PrivacyContactProblem,
} from "./privacy-contact.js";
export { isPlainWebAddress } from "./web-address.js";
export { isValidTelephone } from "./telephone.js";
export { defaultGuestCount, isValidGuestCount, MAX_GUEST_COUNT } from "./guest-count.js";
export {
  DINING_POLICIES,
  DININGS,
  type Dining,
  type DiningPolicy,
  type DiningStart,
} from "./dining.js";
export { int4InRange } from "./int4-range.js";
export { MEDIA_FILENAME } from "./media-filename.js";
export { formatEquipmentCode, parseEquipmentCode, type EquipmentKind } from "./equipment-code.js";
export {
  equipmentRole,
  checkEquipmentPick,
  equipmentChanges,
  mayTakeOver,
  type EquipmentVia,
  type EquipmentRoleState,
} from "./equipment-takeover.js";
export { tillProviderForReader, type TillReaderProvider } from "./till-card-provider.js";
export { causeLayers, firstCodeInCauseChain, MAX_CAUSE_DEPTH } from "./cause-chain.js";
export { DISK_FULL_RESULT_CODE, diskFullIn, sqliteFailureOf } from "./engine-failure.js";
export { BUILD_HEADER } from "./build-header.js";
export {
  PERSON_HEADER,
  VENUE_MODE_HEADER,
  REQUEST_ID_HEADER,
  LIVE_HEADER,
  DEV_DEVICE_HEADER,
  DEVICE_CLOCK_HEADER,
} from "./person-header.js";
export { quoteLiteral } from "./sql-literal.js";
export { blankComments, blankCommentsAndLiterals, mapComments } from "./source-comments.js";
export type { ResourceIdentity, ResourceChange, ChangeSource } from "./live-updates.js";
export { SETTINGS_CHANGE_TYPE, settingsChangeType } from "./live-updates.js";

export {
  optionAnswersKey,
  optionSnapshotNames,
  type OptionSelection,
  type OptionSnapshot,
} from "./option-selection.js";
export type { ExtraSelection } from "./extra-selection.js";
export type {
  DeleteImpact,
  DeleteImpactItem,
  DeleteImpactRefusal,
  DeleteTarget,
  PrinterDeleteImpact,
} from "./delete-impact.js";
export { deleteTargetName } from "./delete-impact.js";
export { CUSTOM_ITEMS_CLASSIFICATION_ID } from "./sale-line-classification.js";
export type { ClassificationEntry, SaleLineClassification } from "./sale-line-classification.js";
export { compareLabels, compareNamedLabels, createLabelComparator } from "./compare-labels.js";
export {
  beforeCurrentBusinessDay,
  earlierBusinessDayCheck,
  businessDayAt,
  businessDayBoundaryAt,
  businessDayBounds,
  cutoverForBusinessDay,
  splitBusinessDayChanges,
  addDay,
  type BusinessDayClock,
  type BusinessDayBounds,
  type CutoverChange,
} from "./business-day-clock.js";
export {
  compareSearchRanks,
  foldCache,
  foldForSearch,
  searchBy,
  searchFor,
  searchRankKey,
  textSearch,
  type NameSearch,
  type SearchRank,
  type TextSearch,
} from "./text-search.js";
export { searchPhone, searchQuestion, searchWords, type SearchPart } from "./word-search.js";
export {
  receiptLogoSource,
  resolveReceiptText,
  resolveReceiptTrim,
  untranslatedLanguages,
} from "./receipt-text.js";
export type {
  DepartmentReceiptConfig,
  DepartmentReceiptPolicy,
  DepartmentReceiptWrite,
  PrintedReceiptTrim,
  ReceiptPresentation,
  ReceiptText,
  VenueReceiptConfig,
  VenueReceiptSettings,
} from "./receipt-text.js";

export type {
  ReceiptElement,
  ReceiptIndent,
  ReceiptStyle,
  ReceiptTable,
  ReceiptTableRow,
  TaxTableRow,
} from "./receipt-document.js";
export type {
  ReceiptPaperWidth,
  StoredReceiptLogoRaster,
  ReceiptLogoRasters,
  ReceiptLogoRaster,
  DepartmentReceiptDiagnostic,
  DepartmentReceiptScope,
} from "./receipt-text.js";
export {
  STATION_COLOURS,
  firstUnusedStationColour,
  isStationColour,
  type StationColour,
} from "./station-colours.js";
export { MIN_PIN_LENGTH } from "./pin.js";
export { TICKET_GROUPINGS, isTicketGrouping, type TicketGrouping } from "./ticket-grouping.js";
export { BUMP_MODES, isBumpMode, type BumpMode } from "./bump-mode.js";
export {
  CHANGES_AFTER_SENDING,
  allowsChangeAfterSending,
  isChangesAfterSending,
  type ChangesAfterSending,
} from "./changes-after-sending.js";

export type {
  RecordExportValue,
  RecordExportAudience,
  RecordExportFormat,
  RecordExportInput,
  RecordExportSection,
  RecordExportDocument,
} from "./record-export-types.js";

export type {
  HandoverKind,
  HandoverPurpose,
  SignedHandoverEnvelope,
} from "./handover-envelope-types.js";

export { compareStationNames } from "./station-names.js";

export {
  CALENDAR_COLOURS,
  isCalendarColour,
  firstUnusedCalendarColour,
  type CalendarColour,
} from "./calendar-colours.js";

export { classifyTimeZone, classifySavedTimeZone, timeZoneOffsetMinutes } from "./time-zone.js";
export type { SavedTimeZone } from "./time-zone.js";
export { zoneDateFormatter, zoneNameFormatter, zoneOffsetFormatter } from "./zone-formatters.js";
export { isUnset } from "./env-value.js";
export {
  builtRelease,
  compareReleaseVersions,
  isReleaseVersion,
  type BuiltRelease,
} from "./built-release.js";
export { readSoftwareProducer } from "./software-producer.js";
export { pricingUnitOf, type PricingUnit } from "./menu-document/pricing-unit.js";
export {
  allergenKinds,
  isAllergenList,
  validateAllergens,
  ALLERGEN_CODES,
  CEREAL_KINDS,
  NUT_KINDS,
  type AllergenCode,
  type Kind,
  type AllergenDeclaration,
  type ProductAllergens,
} from "./menu-document/allergens.js";
export {
  resolveMenuText,
  menuPriceRange,
  tilePrice,
  type MenuView,
  type MenuText,
} from "./menu-document/customer-menu-presentation.js";
export {
  validateDietaryDeclarations,
  expandDietaryDeclarations,
  validateDietarySuitability,
  DIETARY_LABELS,
  DIETARY_SUITABILITY,
  type DietaryLabel,
  type DietarySuitability,
} from "./menu-document/dietary-declarations.js";
export {
  validateContainsTag,
  validateDietOverride,
  UNDECLARED_DIET,
  overlayDietProfile,
  assertDietOverrideDisjoint,
  CONTAINS_TAGS,
  type ContainsTag,
  type DietLabel,
  type DietOverride,
  type DietProfile,
} from "./menu-document/dietary.js";
export type {
  ValueSource,
  Place,
  Candidate,
  Setting,
  CombinedOffer,
  CombineInput,
  MenuClash,
} from "./menu-document/menu-combine-types.js";
export type {
  OverlayOfferField,
  FrozenExtraItem,
  FrozenOptionLabel,
  FrozenOfferedModifier,
  FrozenOfferVariant,
  FrozenOffer,
  DocumentMember,
  DocumentList,
  DocumentTile,
  HomeOrder,
  DeviceHome,
  MenuDocument,
  PublishedSetMenu,
  SetMenuFrozenOffer,
  SetMenuOfferVariant,
  ServedSetMenu,
  ServedSetMenuCopy,
  ServedSetMenuOffer,
  LiveExtraItem,
  LiveOptionsList,
  LiveOfferedModifier,
  LiveOffer,
  MenuField,
  MenuTarget,
  MenuOccurrence,
  MenuChangeSource,
  MenuChangeBody,
  MenuChange,
  ProductChangeField,
  SectionChangeField,
  SetMenuChangeField,
  MenuStatus,
  MenuPreview,
  PublishedMenuVersion,
  OvertakenEdition,
  QueuedEdition,
  MenuEdition,
  MenuPublications,
  LocalTime,
  MenuPublicationsAnswer,
  MenuUnavailable,
  ServedMenu,
  MenuState,
  LastOrdersState,
  NextServicePeriod,
} from "./menu-document/menu-document-types.js";
export type {
  MenuItem,
  MenuOffer,
  MenuOfferVariant,
  MenuVariant,
  MenuPriceVariant,
  MenuPriceRow,
  MenuDeleteImpact,
  MenuDeletePeriod,
  AvailableProduct,
  AccessibleMenu,
  OfferedExtraItem,
  OfferedExtrasList,
  OfferedOptionsList,
  OfferedModifier,
} from "./menu-document/menu-types.js";
export type {
  OptionLabel,
  OptionList,
  OptionListRow,
  OptionLabelInput,
  OptionListInput,
  OptionListSaveBody,
  ExtraListItem,
  ExtraList,
  ExtraListRow,
  ExtraListItemInput,
  ExtraListInput,
  OptionListDependants,
  ExtraListDependants,
} from "./menu-document/modifier-list-types.js";
export { newCustomerText, newCustomerPresentation } from "./menu-document/new-customer-text.js";
export {
  isProductOrdering,
  PRODUCT_ORDERINGS,
  type ProductOrdering,
} from "./menu-document/product-ordering.js";
export {
  staffPresentationName,
  joinCustomerPresentationText,
  nonBlankTranslations,
  customerPresentationText,
  kitchenPresentationName,
  type ProductPresentation,
} from "./menu-document/product-presentation.js";
export type {
  ProductModifierRef,
  Unit,
  SellableUnit,
  ProductVariant,
  ProductVariantInput,
  ListedVariant,
  Product,
  ProductEditorInput,
  ProductRouting,
  ProductEditorBody,
  ProductEditorSaveBody,
  InheritedValues,
  TakeawayVatChange,
  ProductEditorValue,
  ProductTakeawayVatRates,
} from "./menu-document/product-types.js";
export type {
  SectionRole,
  MemberRef,
  ShortcutRef,
  TileRef,
  SectionMember,
  SectionDetails,
  IncludeFolderOverrides,
  IncludeFolder,
  IncludeFolderInput,
  Presentation,
  SectionInput,
  HomeTile,
  MenuHome,
  MenuHomeSaveInput,
  MenuHomeSaveResult,
} from "./menu-document/section-types.js";
export type {
  MenuKind,
  SetMenuLine,
  SetMenuProblem,
  SetMenuTerms,
} from "./menu-document/set-menu-types.js";
export {
  highestRates,
  rateOn,
  isCalendarDate,
  localCalendarDate,
  localToday,
  type DatedRate,
} from "./menu-document/vat-rates.js";
export {
  HOME_ORDERS,
  DEFAULT_HOME_ORDER,
  HOME_GRID_COLUMNS,
  arrangeHome,
  tileFill,
  shownMembers,
  openedSection,
  tilePaths,
  sectionTrail,
  indexDocument,
  type HomeBlock,
  type TileFill,
  type HomeIndex,
  type SectionStep,
} from "./menu-document/device-home.js";
export {
  isStoredColor,
  colorOrNull,
  categoryColorSource,
  categoryColor,
  effectiveColor,
  type ColorNode,
  type ColorSource,
} from "./menu-document/color-inheritance.js";
export {
  MENU_TRANSLATION_KINDS,
  TRANSLATION_GAP_KINDS,
  type ModuleTranslationKind,
} from "./content-translation-kinds.js";
export type {
  TranslationGapKind,
  TranslationGapReason,
  TranslationGap,
  LanguageTranslationGaps,
  LanguageTranslationGapCount,
} from "./content-translation-report-types.js";
export { allergyClashes, canonicalAllergens, type AllergenMap } from "./allergen-map.js";
export type { KitchenAllergyBlock, KitchenNoteChange } from "./kitchen-notice-types.js";
export {
  REASON_KINDS,
  ADJUSTMENT_ACTIONS,
  type ReasonKind,
  type AdjustmentAction,
  type AdjustmentPolicySnapshot,
  type PendingDiscountView,
} from "./adjustment-policy-types.js";

export { parseDeliveryIntent } from "./document-delivery.js";
export type {
  RoutingOrigin,
  DocumentChoice,
  Designation,
  DeliveryContext,
  PrintIntent,
  EmailIntent,
  DeliveryIntent,
  DeliveryResult,
  InvoiceSave,
  InvoiceSaveResult,
  DocumentOffers,
} from "./document-delivery.js";

export type { LegalAbout } from "./legal-about.js";

export {
  publicGuestMenu,
  findGuestDish,
  CUSTOMER_MENU_PHOTO_SIZES,
  isCustomerMenuAddress,
  CUSTOMER_MENU_FONT_FIELDS,
  CUSTOMER_MENU_FONT_HASH,
  CUSTOMER_MENU_FONT_MAX_BYTES,
  isCustomerMenuFontFile,
  type CustomerMenuFontField,
  type CustomerMenuFontReference,
  type CustomerMenuStyleInput,
  type CustomerMenuAppearance,
  type CustomerMenuFont,
  type CustomerMenuStyleAppearance,
  type CustomerMenuOnlineSettings,
  type CustomerMenuPhotoSize,
  type CustomerMenuPreview,
  type CustomerMenuStyle,
  type CustomerMenuStyleCommand,
  type PublicGuestMenu,
  type GuestMember,
  type GuestChoice,
  type GuestDeclarations,
} from "./menu-document/guest-menu.js";
export {
  checkedCustomerMenuPrint,
  CUSTOMER_MENU_PRINT_CHOICES,
  CUSTOMER_MENU_PRINT_LAYOUTS,
  DEFAULT_CUSTOMER_MENU_PRINT,
  SET_MENU_PRINT_LAYOUTS,
  type CustomerMenuPrintPreferences,
  printSectionsFor,
  type PrintSection,
  type CustomerMenuSettings,
} from "./menu-document/customer-menu-print.js";
export {
  collectionAddressWord,
  customerBookingPath,
  customerOrderPath,
  customerMenuPath,
  parseCustomerMenuPath,
} from "./customer-menu-paths.js";
export { guestMenuWords, reportContentUrl } from "./i18n/guest-menu.js";
export { RESET_BOX, RECOVERY_RESET } from "./i18n/reset-box.js";
export { BOX_CANNOT_START } from "./i18n/box-cannot-start.js";
export { DASHBOARD_NAMES } from "./i18n/app-names.js";
export { DOCUMENT_LABELS } from "./i18n/document-labels.js";
export { NEW_TAB_LINK_LABELS } from "./i18n/link-labels.js";
export { allergenKindName, allergenLabel, allergenName, dietName } from "./i18n/nutrition-names.js";

export { isSqlIdentifier } from "./sql-identifier.js";

export { BUILT_IN_ROLE_NAMES } from "./i18n/access-role-names.js";

export {
  BUILT_IN_LABEL,
  PERSON_ROLE_NAMES,
  shownRoleName,
  PERSON_STATUS_NAMES,
  NO_ACCESS_ROLE_NAMES,
} from "./i18n/person-list-labels.js";
export { normalisePrefix } from "./bucket-prefix.js";

export { steadyNow } from "./steady-clock.js";

export { parseAcceptLanguage } from "./accept-language.js";
export { matchLanguage, matchLocale, type LocalePreference } from "./language-match.js";
export { pickStaffText, staffCatalogueText, type RegionalStaffText } from "./staff-catalogue.js";
export { formatInvalidFieldsMessage } from "./i18n/form-counts.js";
export {
  fitSetMenus,
  MAX_SET_MENU_AMOUNT_CENTS,
  MAX_SET_MENU_MIXES,
  type SetMenuDish,
  type SetMenuFit,
  type SetMenuFitInput,
  type SetMenuFitPrevious,
  type SetMenuOffer,
  type SetMenuOfferDish,
  type SetMenuOfferLine,
  type SetMenuOnBill,
  type SetMenuPlace,
} from "./set-menu-fit.js";

export {
  copiesListing,
  newBillVersionOf,
  placeInOrder,
  setMenuCopyOf,
  setMenuOfferOf,
  setMenuProductIds,
  type BillSetMenu,
  type BillSetMenuState,
  type DishPlace,
  type DishToPlace,
  type PlacedDish,
  type SetMenuCopy,
} from "./set-menu-bill.js";

export {
  BOX_FILE_VARIABLES,
  ENVIRONMENT_VARIABLES,
  PRINT_AGENT_ONLY_NAMES,
  readVariable,
  unknownVariables,
  type BoxFile,
  type EnvironmentVariableName,
  type VariableKind,
  type VariableSource,
  type VariableSpec,
} from "./environment-variables.js";

export {
  groupSetMenus,
  type SetMenuGrouping,
  type SetMenuGroupingDiscount,
  type SetMenuGroupingDish,
  type SetMenuGroupingInput,
  type SetMenuGroupingPrevious,
} from "./set-menu-grouping.js";

export type {
  MenuStructureMemberInput,
  MenuStructurePriceInput,
  MenuStructureSaveInput,
  MenuStructureSaveResult,
} from "./menu-document/menu-structure-save-types.js";

export {
  DEMO_STARTER_STAFF_LANGUAGES,
  STARTER_STAFF_LANGUAGES,
  isDemoStarterStaffLanguage,
  isStarterStaffLanguage,
  type StarterStaffLanguage,
} from "./starter-staff-language.js";

export { TAX_OFFICE_NUMBER_PATTERNS } from "./tax-office-numbers.js";
export { GUIDE_LANGUAGES, guideLanguage } from "./guide-language.js";

export { choiceRuleText } from "./choice-rule.js";
export { HARDWARE_UNITS, isBuiltInUnit, type HardwareUnit } from "./hardware-unit.js";
export {
  editedFromTyped,
  groupSummaryText,
  isTypedAmount,
  readableQuantity,
  storedFromTyped,
  trimQuantityForDisplay,
  typedFromStored,
  typedUnit,
  type ReadableQuantity,
} from "./readable-quantity.js";
export { takesExtras, type ExtrasUnit } from "./unit-extras.js";
export {
  placedGroups,
  sendAllGroups,
  type SubmitGroup,
  draftGroupKey,
  draftPlacementContext,
  heldOrder,
  heldViews,
  lineCourseId,
  placeDraftLines,
  placeFor,
  placeRelease,
  samePlace,
  type Place as DraftPlace,
  type HeldGroupView,
  type PlaceContext,
} from "./draft-place.js";

export {
  preparationFinished,
  canHandOverCounterOrder,
  waitingOrderReady,
} from "./counter-ready.js";
export { allergyGuestName, onlineLabel } from "./i18n/online-guest.js";
export { lineSeats, type TableFigures } from "./table-type.js";
export { keepsSetEnd } from "./booking-end.js";
export { bookingTableNames } from "./booking-table-names.js";
export { PERMISSION_LABELS } from "./i18n/permission-labels.js";
