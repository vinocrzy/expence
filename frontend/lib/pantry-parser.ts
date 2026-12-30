/**
 * pantry-parser.ts
 *
 * Pure, offline-first grocery classifier, line-item extractor, unit normalizer,
 * and freshness estimator for the Virtual Pantry / Smart Grocery Inventory feature.
 *
 * Zero React or DB imports — safe to run in components, services, workers, and tests.
 */

import type {
  Category,
  PantryBaseUnit,
  PantryCategory,
  PantryItem,
  PantrySettings,
  Transaction,
} from './db-types';
import { getSplitPieces } from './split-utils';

// ─────────────────────────────────────────────────────────────────────────────
// CATEGORY METADATA
// ─────────────────────────────────────────────────────────────────────────────

export interface PantryCategoryMeta {
  id: PantryCategory;
  label: string;
  shortLabel: string;
  defaultShelfLifeDays: number;
  colorClass: string;
  badgeClass: string;
  dotClass: string;
}

export const PANTRY_CATEGORIES: PantryCategory[] = [
  'GROCERIES',
  'VEGETABLES',
  'FRUITS',
  'NON_VEG',
  'DAIRY',
  'ESSENTIALS',
];

export const PANTRY_CATEGORY_META: Record<PantryCategory, PantryCategoryMeta> = {
  GROCERIES: {
    id: 'GROCERIES',
    label: 'Groceries & Staples',
    shortLabel: 'Groceries',
    defaultShelfLifeDays: 30,
    colorClass: 'text-amber-400',
    badgeClass: 'bg-amber-500/15 text-amber-300 border-amber-500/25',
    dotClass: 'bg-amber-400',
  },
  VEGETABLES: {
    id: 'VEGETABLES',
    label: 'Vegetables',
    shortLabel: 'Vegetables',
    defaultShelfLifeDays: 7,
    colorClass: 'text-emerald-400',
    badgeClass: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/25',
    dotClass: 'bg-emerald-400',
  },
  FRUITS: {
    id: 'FRUITS',
    label: 'Fruits',
    shortLabel: 'Fruits',
    defaultShelfLifeDays: 6,
    colorClass: 'text-orange-400',
    badgeClass: 'bg-orange-500/15 text-orange-300 border-orange-500/25',
    dotClass: 'bg-orange-400',
  },
  NON_VEG: {
    id: 'NON_VEG',
    label: 'Non-Vegetarian',
    shortLabel: 'Non-Veg',
    defaultShelfLifeDays: 3,
    colorClass: 'text-rose-400',
    badgeClass: 'bg-rose-500/15 text-rose-300 border-rose-500/25',
    dotClass: 'bg-rose-400',
  },
  DAIRY: {
    id: 'DAIRY',
    label: 'Dairy & Bakery',
    shortLabel: 'Dairy',
    defaultShelfLifeDays: 4,
    colorClass: 'text-sky-400',
    badgeClass: 'bg-sky-500/15 text-sky-300 border-sky-500/25',
    dotClass: 'bg-sky-400',
  },
  ESSENTIALS: {
    id: 'ESSENTIALS',
    label: 'Household Essentials',
    shortLabel: 'Essentials',
    defaultShelfLifeDays: 30,
    colorClass: 'text-purple-400',
    badgeClass: 'bg-purple-500/15 text-purple-300 border-purple-500/25',
    dotClass: 'bg-purple-400',
  },
};

export const DEFAULT_PANTRY_SETTINGS: PantrySettings = {
  trackedCategoryIds: [],
  trackedSubCategoryIds: [],
  autoIngestEnabled: false,
  lookbackDays: 30,
};

// ─────────────────────────────────────────────────────────────────────────────
// BUILT-IN ITEM CATALOG (Indian + General Household Focus)
// ─────────────────────────────────────────────────────────────────────────────

export interface CatalogItem {
  canonicalName: string;
  pantryCategory: PantryCategory;
  defaultUnit: PantryBaseUnit;
  shelfLifeDays: number;
  aliases: string[];
  isStaple?: boolean;
}

export const PANTRY_CATALOG: CatalogItem[] = [
  // ── Groceries & Staples ───────────────────────────────────────────────────
  { canonicalName: 'Basmati Rice', pantryCategory: 'GROCERIES', defaultUnit: 'g', shelfLifeDays: 60, aliases: ['basmati rice', 'basmati'], isStaple: true },
  { canonicalName: 'Rice', pantryCategory: 'GROCERIES', defaultUnit: 'g', shelfLifeDays: 45, aliases: ['rice', 'sona masoori', 'ponni rice', 'idli rice', 'raw rice', 'boiled rice', 'chawal', 'arisi'], isStaple: true },
  { canonicalName: 'Wheat Flour', pantryCategory: 'GROCERIES', defaultUnit: 'g', shelfLifeDays: 30, aliases: ['wheat flour', 'atta', 'wheat', 'godhumai', 'aashirvaad', 'chakki atta', 'whole wheat'], isStaple: true },
  { canonicalName: 'Maida', pantryCategory: 'GROCERIES', defaultUnit: 'g', shelfLifeDays: 45, aliases: ['maida', 'all purpose flour', 'refined flour'] },
  { canonicalName: 'Rava', pantryCategory: 'GROCERIES', defaultUnit: 'g', shelfLifeDays: 30, aliases: ['rava', 'sooji', 'suji', 'semolina'] },
  { canonicalName: 'Besan', pantryCategory: 'GROCERIES', defaultUnit: 'g', shelfLifeDays: 45, aliases: ['besan', 'gram flour', 'kadalai maavu'] },
  { canonicalName: 'Poha', pantryCategory: 'GROCERIES', defaultUnit: 'g', shelfLifeDays: 45, aliases: ['poha', 'aval', 'flattened rice'] },
  { canonicalName: 'Oats', pantryCategory: 'GROCERIES', defaultUnit: 'g', shelfLifeDays: 60, aliases: ['oats', 'rolled oats', 'quaker oats'] },
  { canonicalName: 'Toor Dal', pantryCategory: 'GROCERIES', defaultUnit: 'g', shelfLifeDays: 45, aliases: ['toor dal', 'tur dal', 'arhar dal', 'pigeon pea', 'thuvaram paruppu'], isStaple: true },
  { canonicalName: 'Moong Dal', pantryCategory: 'GROCERIES', defaultUnit: 'g', shelfLifeDays: 45, aliases: ['moong dal', 'mung dal', 'green gram', 'paasi paruppu'] },
  { canonicalName: 'Urad Dal', pantryCategory: 'GROCERIES', defaultUnit: 'g', shelfLifeDays: 45, aliases: ['urad dal', 'black gram', 'ulundhu'] },
  { canonicalName: 'Chana Dal', pantryCategory: 'GROCERIES', defaultUnit: 'g', shelfLifeDays: 45, aliases: ['chana dal', 'bengal gram', 'kadalai paruppu'] },
  { canonicalName: 'Masoor Dal', pantryCategory: 'GROCERIES', defaultUnit: 'g', shelfLifeDays: 45, aliases: ['masoor dal', 'red lentil'] },
  { canonicalName: 'Dal / Pulses', pantryCategory: 'GROCERIES', defaultUnit: 'g', shelfLifeDays: 45, aliases: ['dal', 'daal', 'pulses', 'lentils', 'paruppu'], isStaple: true },
  { canonicalName: 'Chickpeas', pantryCategory: 'GROCERIES', defaultUnit: 'g', shelfLifeDays: 60, aliases: ['chickpeas', 'chole', 'kabuli chana', 'chana', 'sundal'] },
  { canonicalName: 'Rajma', pantryCategory: 'GROCERIES', defaultUnit: 'g', shelfLifeDays: 60, aliases: ['rajma', 'kidney beans'] },
  { canonicalName: 'Groundnut', pantryCategory: 'GROCERIES', defaultUnit: 'g', shelfLifeDays: 45, aliases: ['groundnut', 'peanut', 'peanuts', 'verkadalai'] },
  { canonicalName: 'Cooking Oil', pantryCategory: 'GROCERIES', defaultUnit: 'ml', shelfLifeDays: 30, aliases: ['cooking oil', 'sunflower oil', 'groundnut oil', 'mustard oil', 'vegetable oil', 'refined oil', 'sesame oil', 'gingelly oil', 'coconut oil', 'olive oil', 'oil'], isStaple: true },
  { canonicalName: 'Ghee', pantryCategory: 'GROCERIES', defaultUnit: 'ml', shelfLifeDays: 60, aliases: ['ghee', 'clarified butter', 'nei'], isStaple: true },
  { canonicalName: 'Salt', pantryCategory: 'GROCERIES', defaultUnit: 'g', shelfLifeDays: 90, aliases: ['salt', 'rock salt', 'sea salt', 'uppu', 'namak'], isStaple: true },
  { canonicalName: 'Sugar', pantryCategory: 'GROCERIES', defaultUnit: 'g', shelfLifeDays: 60, aliases: ['sugar', 'cheeni', 'sakkarai'], isStaple: true },
  { canonicalName: 'Jaggery', pantryCategory: 'GROCERIES', defaultUnit: 'g', shelfLifeDays: 60, aliases: ['jaggery', 'gur', 'vellam'] },
  { canonicalName: 'Tea Powder', pantryCategory: 'GROCERIES', defaultUnit: 'g', shelfLifeDays: 45, aliases: ['tea powder', 'tea dust', 'tea leaf', 'chai patti', 'green tea', 'tea'], isStaple: true },
  { canonicalName: 'Coffee', pantryCategory: 'GROCERIES', defaultUnit: 'g', shelfLifeDays: 45, aliases: ['coffee powder', 'filter coffee', 'instant coffee', 'bru', 'nescafe', 'coffee'] },
  { canonicalName: 'Turmeric Powder', pantryCategory: 'GROCERIES', defaultUnit: 'g', shelfLifeDays: 90, aliases: ['turmeric powder', 'turmeric', 'haldi', 'manjal'] },
  { canonicalName: 'Chilli Powder', pantryCategory: 'GROCERIES', defaultUnit: 'g', shelfLifeDays: 90, aliases: ['chilli powder', 'chili powder', 'red chilli powder', 'mirchi powder', 'lal mirch'] },
  { canonicalName: 'Coriander Powder', pantryCategory: 'GROCERIES', defaultUnit: 'g', shelfLifeDays: 90, aliases: ['coriander powder', 'dhania powder', 'malli thool'] },
  { canonicalName: 'Garam Masala', pantryCategory: 'GROCERIES', defaultUnit: 'pack', shelfLifeDays: 90, aliases: ['garam masala', 'sambar powder', 'rasam powder', 'biryani masala', 'chole masala', 'masala', 'spices'] },
  { canonicalName: 'Cumin Seeds', pantryCategory: 'GROCERIES', defaultUnit: 'g', shelfLifeDays: 90, aliases: ['cumin seeds', 'cumin', 'jeera', 'seeragam'] },
  { canonicalName: 'Mustard Seeds', pantryCategory: 'GROCERIES', defaultUnit: 'g', shelfLifeDays: 90, aliases: ['mustard seeds', 'rai', 'kadugu'] },
  { canonicalName: 'Black Pepper', pantryCategory: 'GROCERIES', defaultUnit: 'g', shelfLifeDays: 90, aliases: ['black pepper', 'pepper', 'milagu', 'kali mirch'] },
  { canonicalName: 'Tamarind', pantryCategory: 'GROCERIES', defaultUnit: 'g', shelfLifeDays: 90, aliases: ['tamarind', 'imli', 'puli'] },
  { canonicalName: 'Vermicelli', pantryCategory: 'GROCERIES', defaultUnit: 'pack', shelfLifeDays: 60, aliases: ['vermicelli', 'semiya', 'seviyan'] },
  { canonicalName: 'Noodles', pantryCategory: 'GROCERIES', defaultUnit: 'pack', shelfLifeDays: 60, aliases: ['noodles', 'maggi', 'yippee', 'ramen', 'instant noodles'] },
  { canonicalName: 'Pasta', pantryCategory: 'GROCERIES', defaultUnit: 'pack', shelfLifeDays: 90, aliases: ['pasta', 'macaroni', 'penne', 'spaghetti'] },
  { canonicalName: 'Biscuits', pantryCategory: 'GROCERIES', defaultUnit: 'pack', shelfLifeDays: 30, aliases: ['biscuits', 'biscuit', 'cookies', 'rusk'] },
  { canonicalName: 'Honey', pantryCategory: 'GROCERIES', defaultUnit: 'ml', shelfLifeDays: 180, aliases: ['honey', 'shahad', 'then'] },
  { canonicalName: 'Dry Fruits', pantryCategory: 'GROCERIES', defaultUnit: 'g', shelfLifeDays: 60, aliases: ['almonds', 'badam', 'cashew', 'cashews', 'kaju', 'raisins', 'kishmish', 'walnuts', 'dates', 'pistachio', 'dry fruits'] },

  // ── Vegetables ────────────────────────────────────────────────────────────
  { canonicalName: 'Onion', pantryCategory: 'VEGETABLES', defaultUnit: 'g', shelfLifeDays: 14, aliases: ['onion', 'onions', 'small onion', 'shallots', 'pyaz', 'vengayam'], isStaple: true },
  { canonicalName: 'Tomato', pantryCategory: 'VEGETABLES', defaultUnit: 'g', shelfLifeDays: 6, aliases: ['tomato', 'tomatoes', 'country tomato', 'cherry tomato', 'tamatar', 'thakkali'], isStaple: true },
  { canonicalName: 'Potato', pantryCategory: 'VEGETABLES', defaultUnit: 'g', shelfLifeDays: 14, aliases: ['potato', 'potatoes', 'aloo', 'urulaikilangu'], isStaple: true },
  { canonicalName: 'Carrot', pantryCategory: 'VEGETABLES', defaultUnit: 'g', shelfLifeDays: 8, aliases: ['carrot', 'carrots', 'gajar'], isStaple: true },
  { canonicalName: 'Green Beans', pantryCategory: 'VEGETABLES', defaultUnit: 'g', shelfLifeDays: 5, aliases: ['green beans', 'french beans', 'beans', 'cluster beans'] },
  { canonicalName: 'Cabbage', pantryCategory: 'VEGETABLES', defaultUnit: 'g', shelfLifeDays: 10, aliases: ['cabbage', 'patta gobhi', 'muttaikose'] },
  { canonicalName: 'Cauliflower', pantryCategory: 'VEGETABLES', defaultUnit: 'pcs', shelfLifeDays: 6, aliases: ['cauliflower', 'gobhi', 'gobi'] },
  { canonicalName: 'Brinjal', pantryCategory: 'VEGETABLES', defaultUnit: 'g', shelfLifeDays: 5, aliases: ['brinjal', 'eggplant', 'baingan', 'kathirikai'] },
  { canonicalName: 'Ladies Finger', pantryCategory: 'VEGETABLES', defaultUnit: 'g', shelfLifeDays: 4, aliases: ['ladies finger', 'lady finger', 'okra', 'bhindi', 'vendakkai'] },
  { canonicalName: 'Capsicum', pantryCategory: 'VEGETABLES', defaultUnit: 'g', shelfLifeDays: 6, aliases: ['capsicum', 'bell pepper', 'shimla mirch', 'kudaimilagai'] },
  { canonicalName: 'Cucumber', pantryCategory: 'VEGETABLES', defaultUnit: 'g', shelfLifeDays: 6, aliases: ['cucumber', 'kheera', 'vellarikai'] },
  { canonicalName: 'Beetroot', pantryCategory: 'VEGETABLES', defaultUnit: 'g', shelfLifeDays: 10, aliases: ['beetroot', 'beet'] },
  { canonicalName: 'Garlic', pantryCategory: 'VEGETABLES', defaultUnit: 'g', shelfLifeDays: 21, aliases: ['garlic', 'lahsun', 'poondu'], isStaple: true },
  { canonicalName: 'Ginger', pantryCategory: 'VEGETABLES', defaultUnit: 'g', shelfLifeDays: 14, aliases: ['ginger', 'adrak', 'inji'], isStaple: true },
  { canonicalName: 'Green Chilli', pantryCategory: 'VEGETABLES', defaultUnit: 'g', shelfLifeDays: 7, aliases: ['green chilli', 'green chili', 'green chillies', 'pachai milagai', 'hari mirch', 'chilli', 'chillies'], isStaple: true },
  { canonicalName: 'Coriander Leaves', pantryCategory: 'VEGETABLES', defaultUnit: 'pack', shelfLifeDays: 4, aliases: ['coriander leaves', 'coriander', 'dhania', 'kothamalli', 'cilantro'], isStaple: true },
  { canonicalName: 'Curry Leaves', pantryCategory: 'VEGETABLES', defaultUnit: 'pack', shelfLifeDays: 6, aliases: ['curry leaves', 'kariveppilai', 'kadi patta'], isStaple: true },
  { canonicalName: 'Mint Leaves', pantryCategory: 'VEGETABLES', defaultUnit: 'pack', shelfLifeDays: 4, aliases: ['mint leaves', 'mint', 'pudina'] },
  { canonicalName: 'Spinach', pantryCategory: 'VEGETABLES', defaultUnit: 'pack', shelfLifeDays: 3, aliases: ['spinach', 'palak', 'keerai', 'methi', 'fenugreek leaves', 'greens'] },
  { canonicalName: 'Drumstick', pantryCategory: 'VEGETABLES', defaultUnit: 'pcs', shelfLifeDays: 6, aliases: ['drumstick', 'drumsticks', 'murungakkai'] },
  { canonicalName: 'Radish', pantryCategory: 'VEGETABLES', defaultUnit: 'g', shelfLifeDays: 7, aliases: ['radish', 'mooli', 'mullangi'] },
  { canonicalName: 'Pumpkin', pantryCategory: 'VEGETABLES', defaultUnit: 'g', shelfLifeDays: 14, aliases: ['pumpkin', 'kaddu', 'poosanikai'] },
  { canonicalName: 'Bottle Gourd', pantryCategory: 'VEGETABLES', defaultUnit: 'pcs', shelfLifeDays: 7, aliases: ['bottle gourd', 'lauki', 'sorakkai'] },
  { canonicalName: 'Bitter Gourd', pantryCategory: 'VEGETABLES', defaultUnit: 'g', shelfLifeDays: 5, aliases: ['bitter gourd', 'karela', 'pavakkai'] },
  { canonicalName: 'Mushroom', pantryCategory: 'VEGETABLES', defaultUnit: 'pack', shelfLifeDays: 4, aliases: ['mushroom', 'mushrooms', 'kalan'] },
  { canonicalName: 'Lemon', pantryCategory: 'VEGETABLES', defaultUnit: 'pcs', shelfLifeDays: 10, aliases: ['lemon', 'lemons', 'lime', 'nimbu', 'elumichai'], isStaple: true },
  { canonicalName: 'Green Peas', pantryCategory: 'VEGETABLES', defaultUnit: 'g', shelfLifeDays: 5, aliases: ['green peas', 'peas', 'matar', 'pattani'] },
  { canonicalName: 'Broccoli', pantryCategory: 'VEGETABLES', defaultUnit: 'pcs', shelfLifeDays: 5, aliases: ['broccoli'] },
  { canonicalName: 'Sweet Corn', pantryCategory: 'VEGETABLES', defaultUnit: 'pcs', shelfLifeDays: 5, aliases: ['sweet corn', 'corn'] },

  // ── Fruits ────────────────────────────────────────────────────────────────
  { canonicalName: 'Apple', pantryCategory: 'FRUITS', defaultUnit: 'g', shelfLifeDays: 10, aliases: ['apple', 'apples', 'seb'], isStaple: true },
  { canonicalName: 'Banana', pantryCategory: 'FRUITS', defaultUnit: 'pcs', shelfLifeDays: 4, aliases: ['banana', 'bananas', 'kela', 'vazhaipazham'], isStaple: true },
  { canonicalName: 'Orange', pantryCategory: 'FRUITS', defaultUnit: 'g', shelfLifeDays: 8, aliases: ['orange', 'oranges', 'santra'] },
  { canonicalName: 'Mango', pantryCategory: 'FRUITS', defaultUnit: 'g', shelfLifeDays: 5, aliases: ['mango', 'mangoes', 'aam', 'mambazham'] },
  { canonicalName: 'Grapes', pantryCategory: 'FRUITS', defaultUnit: 'g', shelfLifeDays: 5, aliases: ['grapes', 'grape', 'angoor'] },
  { canonicalName: 'Pomegranate', pantryCategory: 'FRUITS', defaultUnit: 'g', shelfLifeDays: 10, aliases: ['pomegranate', 'anar', 'maadhulai'] },
  { canonicalName: 'Papaya', pantryCategory: 'FRUITS', defaultUnit: 'pcs', shelfLifeDays: 4, aliases: ['papaya', 'papita'] },
  { canonicalName: 'Watermelon', pantryCategory: 'FRUITS', defaultUnit: 'pcs', shelfLifeDays: 5, aliases: ['watermelon', 'tarbuj'] },
  { canonicalName: 'Pineapple', pantryCategory: 'FRUITS', defaultUnit: 'pcs', shelfLifeDays: 5, aliases: ['pineapple', 'ananas'] },
  { canonicalName: 'Guava', pantryCategory: 'FRUITS', defaultUnit: 'g', shelfLifeDays: 5, aliases: ['guava', 'amrood', 'koyya'] },
  { canonicalName: 'Sweet Lime', pantryCategory: 'FRUITS', defaultUnit: 'g', shelfLifeDays: 8, aliases: ['sweet lime', 'mosambi', 'sathukudi'] },
  { canonicalName: 'Kiwi', pantryCategory: 'FRUITS', defaultUnit: 'pcs', shelfLifeDays: 7, aliases: ['kiwi'] },
  { canonicalName: 'Strawberry', pantryCategory: 'FRUITS', defaultUnit: 'pack', shelfLifeDays: 3, aliases: ['strawberry', 'strawberries'] },
  { canonicalName: 'Muskmelon', pantryCategory: 'FRUITS', defaultUnit: 'pcs', shelfLifeDays: 4, aliases: ['muskmelon', 'kharbuja'] },
  { canonicalName: 'Avocado', pantryCategory: 'FRUITS', defaultUnit: 'pcs', shelfLifeDays: 4, aliases: ['avocado', 'butter fruit'] },
  { canonicalName: 'Pear', pantryCategory: 'FRUITS', defaultUnit: 'g', shelfLifeDays: 7, aliases: ['pear', 'pears'] },
  { canonicalName: 'Coconut', pantryCategory: 'FRUITS', defaultUnit: 'pcs', shelfLifeDays: 10, aliases: ['coconut', 'tender coconut', 'thengai', 'nariyal'] },

  // ── Non-Vegetarian ────────────────────────────────────────────────────────
  { canonicalName: 'Chicken', pantryCategory: 'NON_VEG', defaultUnit: 'g', shelfLifeDays: 3, aliases: ['chicken breast', 'chicken curry cut', 'chicken', 'murgh', 'kozhi'], isStaple: true },
  { canonicalName: 'Fish', pantryCategory: 'NON_VEG', defaultUnit: 'g', shelfLifeDays: 2, aliases: ['fish', 'salmon', 'rohu', 'pomfret', 'king fish', 'seer fish', 'mackerel', 'meen', 'machli'] },
  { canonicalName: 'Mutton', pantryCategory: 'NON_VEG', defaultUnit: 'g', shelfLifeDays: 3, aliases: ['mutton', 'lamb', 'goat meat'] },
  { canonicalName: 'Eggs', pantryCategory: 'NON_VEG', defaultUnit: 'pcs', shelfLifeDays: 14, aliases: ['eggs', 'egg', 'country eggs', 'brown eggs', 'anda', 'muttai'], isStaple: true },
  { canonicalName: 'Prawns', pantryCategory: 'NON_VEG', defaultUnit: 'g', shelfLifeDays: 2, aliases: ['prawns', 'prawn', 'shrimp', 'iral'] },
  { canonicalName: 'Crab', pantryCategory: 'NON_VEG', defaultUnit: 'g', shelfLifeDays: 2, aliases: ['crab', 'nandu'] },

  // ── Dairy & Bakery ────────────────────────────────────────────────────────
  { canonicalName: 'Milk', pantryCategory: 'DAIRY', defaultUnit: 'ml', shelfLifeDays: 2, aliases: ['milk', 'toned milk', 'full cream milk', 'doodh', 'paal', 'aavin'], isStaple: true },
  { canonicalName: 'Curd', pantryCategory: 'DAIRY', defaultUnit: 'ml', shelfLifeDays: 4, aliases: ['curd', 'yogurt', 'dahi', 'thayir'], isStaple: true },
  { canonicalName: 'Paneer', pantryCategory: 'DAIRY', defaultUnit: 'g', shelfLifeDays: 5, aliases: ['paneer', 'cottage cheese'] },
  { canonicalName: 'Butter', pantryCategory: 'DAIRY', defaultUnit: 'g', shelfLifeDays: 21, aliases: ['butter', 'amul butter', 'makkhan'] },
  { canonicalName: 'Cheese', pantryCategory: 'DAIRY', defaultUnit: 'pack', shelfLifeDays: 21, aliases: ['cheese', 'cheese slice', 'mozzarella', 'cheddar'] },
  { canonicalName: 'Buttermilk', pantryCategory: 'DAIRY', defaultUnit: 'ml', shelfLifeDays: 2, aliases: ['buttermilk', 'chaas', 'mor'] },
  { canonicalName: 'Bread', pantryCategory: 'DAIRY', defaultUnit: 'pack', shelfLifeDays: 4, aliases: ['brown bread', 'wheat bread', 'white bread', 'milk bread', 'bread', 'bun', 'buns', 'pav'], isStaple: true },
  { canonicalName: 'Idli/Dosa Batter', pantryCategory: 'DAIRY', defaultUnit: 'g', shelfLifeDays: 4, aliases: ['idli batter', 'dosa batter', 'idli dosa batter', 'batter', 'idly batter'] },

  // ── Household Essentials ──────────────────────────────────────────────────
  { canonicalName: 'Dishwash Liquid', pantryCategory: 'ESSENTIALS', defaultUnit: 'ml', shelfLifeDays: 30, aliases: ['dishwash liquid', 'dishwash', 'vim', 'pril', 'vessel cleaner'], isStaple: true },
  { canonicalName: 'Detergent', pantryCategory: 'ESSENTIALS', defaultUnit: 'g', shelfLifeDays: 30, aliases: ['detergent', 'washing powder', 'surf', 'ariel', 'tide', 'rin', 'liquid detergent'], isStaple: true },
  { canonicalName: 'Bath Soap', pantryCategory: 'ESSENTIALS', defaultUnit: 'pcs', shelfLifeDays: 30, aliases: ['bath soap', 'body soap', 'soap', 'hand soap'] },
  { canonicalName: 'Handwash', pantryCategory: 'ESSENTIALS', defaultUnit: 'ml', shelfLifeDays: 30, aliases: ['handwash', 'hand wash', 'dettol'] },
  { canonicalName: 'Shampoo', pantryCategory: 'ESSENTIALS', defaultUnit: 'ml', shelfLifeDays: 45, aliases: ['shampoo', 'conditioner'] },
  { canonicalName: 'Toothpaste', pantryCategory: 'ESSENTIALS', defaultUnit: 'pack', shelfLifeDays: 45, aliases: ['toothpaste', 'colgate', 'pepsodent', 'sensodyne', 'toothbrush'] },
  { canonicalName: 'Tissue Paper', pantryCategory: 'ESSENTIALS', defaultUnit: 'pack', shelfLifeDays: 30, aliases: ['tissue paper', 'tissue', 'paper towel', 'kitchen towel', 'napkin', 'napkins', 'toilet roll'] },
  { canonicalName: 'Garbage Bags', pantryCategory: 'ESSENTIALS', defaultUnit: 'pack', shelfLifeDays: 30, aliases: ['garbage bags', 'trash bags', 'bin bags'] },
  { canonicalName: 'Floor Cleaner', pantryCategory: 'ESSENTIALS', defaultUnit: 'ml', shelfLifeDays: 45, aliases: ['floor cleaner', 'lizol', 'phenyl'] },
  { canonicalName: 'Toilet Cleaner', pantryCategory: 'ESSENTIALS', defaultUnit: 'ml', shelfLifeDays: 45, aliases: ['toilet cleaner', 'harpic'] },
  { canonicalName: 'Drinking Water', pantryCategory: 'ESSENTIALS', defaultUnit: 'pcs', shelfLifeDays: 7, aliases: ['water can', 'drinking water', 'bisleri', 'mineral water', '20l water'] },
];

// Precompute alias lookup table sorted longest-first for greedy accurate matching
interface AliasEntry {
  alias: string;
  regex: RegExp;
  item: CatalogItem;
}

const escapeRegex = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const ALIAS_ENTRIES: AliasEntry[] = PANTRY_CATALOG.flatMap((item) =>
  item.aliases.map((alias) => ({
    alias: alias.toLowerCase(),
    regex: new RegExp(`\\b${escapeRegex(alias.toLowerCase())}\\b`, 'i'),
    item,
  })),
).sort((a, b) => b.alias.length - a.alias.length);

// ─────────────────────────────────────────────────────────────────────────────
// KEYWORD & MERCHANT CLASSIFIERS
// ─────────────────────────────────────────────────────────────────────────────

const GROCERY_CATEGORY_HINTS = [
  'grocer',
  'vegetable',
  'veggie',
  'fruits',
  'fruit',
  'non-veg',
  'non veg',
  'nonveg',
  'meat',
  'fish',
  'poultry',
  'chicken',
  'egg',
  'dairy',
  'milk',
  'provision',
  'kirana',
  'supermarket',
  'pantry',
  'kitchen',
  'household',
  'essential',
  'ration',
];

const DINING_CATEGORY_EXCLUSIONS = [
  'dining',
  'restaurant',
  'eating out',
  'food delivery',
  'cafe',
  'coffee shop',
  'takeout',
  'takeaway',
  'fast food',
  'snack',
  'street food',
  'party',
  'bar',
  'pub',
  'fuel',
  'petrol',
  'diesel',
  'transport',
  'rent',
  'emi',
  'bill',
  'utility',
  'utilities',
  'medical',
  'pharmacy',
  'medicine',
  'cloth',
  'salary',
];

const COOKED_FOOD_EXCLUSIONS = [
  'biryani',
  'briyani',
  'fried rice',
  'shawarma',
  'pizza',
  'burger',
  'sandwich',
  'dosa',
  'idli',
  'parotta',
  'paratha',
  'meals',
  'thali',
  'curry',
  'gravy',
  'tandoori',
  'kebab',
  'tikka',
  'kfc',
  'mcdonald',
  'domino',
  'starbucks',
  'zomato',
  'swiggy food',
  'lunch',
  'dinner',
  'breakfast',
  'restaurant',
  'hotel',
  'cafe',
  'tea shop',
  'juice shop',
];

const GROCERY_MERCHANT_KEYWORDS = [
  'zepto',
  'blinkit',
  'instamart',
  'swiggy instamart',
  'bigbasket',
  'big basket',
  'bbdaily',
  'dmart',
  'd-mart',
  'reliance fresh',
  'reliance smart',
  'smart bazaar',
  'jiomart',
  'more supermarket',
  'spencer',
  'nilgiris',
  'ratnadeep',
  'licious',
  'freshtohome',
  'fresh to home',
  'tendercuts',
  'country delight',
  'milkbasket',
  'supermarket',
  'provision',
  'kirana',
  'grocer',
  'grocery',
  'groceries',
  'mandi',
  'sabzi',
  'vegetable',
  'vegetables',
  'veggies',
  'fruits',
  'fruit',
  'non-veg',
  'non veg',
  'meat shop',
  'chicken shop',
  'fish market',
  'mutton shop',
  'market',
  'fresh',
  'mart',
];

// Filler / non-item words that shouldn't become fake pantry items
const GENERIC_NON_ITEM_WORDS = new Set([
  'bought',
  'spent',
  'paid',
  'purchase',
  'purchased',
  'order',
  'ordered',
  'grocery',
  'groceries',
  'vegetable',
  'vegetables',
  'veggies',
  'veg',
  'fruits',
  'fruit',
  'non veg',
  'non-veg',
  'nonveg',
  'essentials',
  'household',
  'items',
  'stuff',
  'monthly',
  'weekly',
  'daily',
  'shopping',
  'bill',
  'total',
  'market',
  'supermarket',
  'store',
  'shop',
  'online',
  'zepto',
  'blinkit',
  'instamart',
  'swiggy',
  'bigbasket',
  'dmart',
  'jiomart',
  'licious',
  'freshtohome',
  'reliance',
  'fresh',
  'mart',
  'kirana',
  'from',
  'at',
  'for',
  'on',
  'the',
  'and',
  'with',
  'rs',
  'inr',
  'rupees',
]);

// ─────────────────────────────────────────────────────────────────────────────
// QUANTITY & UNIT NORMALIZATION
// ─────────────────────────────────────────────────────────────────────────────

export interface ParsedQuantity {
  quantity: number;
  baseUnit: PantryBaseUnit;
  rawQuantity: string;
}

const UNIT_PATTERN =
  '(?:kgs?|kilo(?:gram)?s?|gms?|grams?|g|ltrs?|litres?|liters?|l|ml|doz(?:en)?|pcs?|pieces?|nos?|units?|packs?|pkts?|packets?|box(?:es)?|bags?|bottles?|cans?|trays?|bunch(?:es)?|jars?|tin|tins)';

function normalizeUnit(num: number, rawUnit: string): { quantity: number; baseUnit: PantryBaseUnit } {
  const u = rawUnit.toLowerCase();

  if (/^(?:kg|kgs|kilo|kilos|kilogram|kilograms)$/.test(u)) {
    return { quantity: roundQty(num * 1000), baseUnit: 'g' };
  }
  if (/^(?:g|gm|gms|gram|grams)$/.test(u)) {
    return { quantity: roundQty(num), baseUnit: 'g' };
  }
  if (/^(?:l|ltr|ltrs|litre|litres|liter|liters)$/.test(u)) {
    return { quantity: roundQty(num * 1000), baseUnit: 'ml' };
  }
  if (u === 'ml') {
    return { quantity: roundQty(num), baseUnit: 'ml' };
  }
  if (/^(?:doz|dozen)$/.test(u)) {
    return { quantity: roundQty(num * 12), baseUnit: 'pcs' };
  }
  if (/^(?:pc|pcs|piece|pieces|no|nos|unit|units)$/.test(u)) {
    return { quantity: roundQty(num), baseUnit: 'pcs' };
  }
  return { quantity: roundQty(num), baseUnit: 'pack' };
}

function roundQty(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 100) / 100;
}

function parseNumericToken(raw: string): number | null {
  const cleaned = raw.trim().toLowerCase();
  if (cleaned === 'half' || cleaned === '1/2') return 0.5;
  if (cleaned === 'quarter' || cleaned === '1/4') return 0.25;
  if (cleaned === 'three quarter' || cleaned === '3/4') return 0.75;
  if (cleaned === 'one') return 1;
  if (cleaned === 'two') return 2;
  if (cleaned === 'a' || cleaned === 'an') return 1;

  const fraction = /^(\d+)\s*\/\s*(\d+)$/.exec(cleaned);
  if (fraction) {
    const den = Number(fraction[2]);
    return den > 0 ? Number(fraction[1]) / den : null;
  }
  const n = Number(cleaned);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/**
 * Extracts quantity/unit and optional inline price from a single item chunk.
 */
function extractQuantityAndPrice(chunk: string): {
  cleaned: string;
  parsedQty?: ParsedQuantity;
  price?: number;
} {
  let working = chunk.trim();
  let price: number | undefined;
  let parsedQty: ParsedQuantity | undefined;

  // 1. Pull explicit currency price like "₹45", "rs. 60", "inr 120"
  const currencyRegex = /(?:₹|rs\.?|inr)\s*(\d+(?:\.\d{1,2})?)/i;
  const currencyMatch = currencyRegex.exec(working);
  if (currencyMatch) {
    price = Number(currencyMatch[1]);
    working = working.replace(currencyMatch[0], ' ').trim();
  }

  // 2. Match numeric/fractional/word quantity + unit (e.g. "2 kg", "500g", "half kg", "1 dozen")
  const qtyUnitRegex = new RegExp(
    `\\b(half|quarter|1\\/2|1\\/4|3\\/4|one|two|\\d+(?:\\.\\d+)?)\\s*(${UNIT_PATTERN})\\b`,
    'i',
  );
  const qtyMatch = qtyUnitRegex.exec(working);
  if (qtyMatch) {
    const num = parseNumericToken(qtyMatch[1]);
    if (num !== null) {
      const normalized = normalizeUnit(num, qtyMatch[2]);
      parsedQty = {
        quantity: normalized.quantity,
        baseUnit: normalized.baseUnit,
        rawQuantity: qtyMatch[0].trim(),
      };
      working = working.replace(qtyMatch[0], ' ').trim();
    }
  } else {
    // 3. Match simple count prefix like "2 apples", "6 eggs", "12 bananas"
    const countPrefixRegex = /^(\d+)\s+([a-zA-Z].*)$/;
    const countMatch = countPrefixRegex.exec(working);
    if (countMatch) {
      const num = Number(countMatch[1]);
      if (num > 0 && num <= 100) {
        parsedQty = {
          quantity: num,
          baseUnit: 'pcs',
          rawQuantity: String(num),
        };
        working = countMatch[2].trim();
      }
    }
  }

  // 4. Clean punctuation and stray hyphens
  working = working
    .replace(/[()[\]{}]/g, ' ')
    .replace(/^[-–—:•*.\s]+|[-–—:•*.\s]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  return { cleaned: working, parsedQty, price };
}

// ─────────────────────────────────────────────────────────────────────────────
// LINE-ITEM PARSING
// ─────────────────────────────────────────────────────────────────────────────

export interface ParsedPantryCandidate {
  canonicalName: string;
  pantryCategory: PantryCategory;
  quantity?: number;
  baseUnit?: PantryBaseUnit;
  rawQuantity?: string;
  rawText: string;
  price?: number;
  shelfLifeDays: number;
  confidence: number; // 0..1
  matchedCatalog: boolean;
  isStaple: boolean;
}

function matchCatalogItem(text: string): CatalogItem | undefined {
  const lower = text.toLowerCase();
  for (const entry of ALIAS_ENTRIES) {
    if (entry.regex.test(lower)) {
      return entry.item;
    }
  }
  return undefined;
}

/**
 * Splits a free-text transaction description into individual item candidates.
 */
function splitDescriptionChunks(description: string): string[] {
  // Strip common leading merchant/verb preambles like "Spent 450 at Zepto on ..." or "BigBasket: ..."
  let text = description.trim();
  const preambleMatch =
    /^(?:(?:spent|paid|bought|purchased|ordered)\s+(?:₹|rs\.?|inr)?\s*\d+(?:\.\d+)?\s+)?(?:at|from|on|via)\s+[^:,\n-]{2,25}?(?:\s+(?:for|on)\s+|[:\-–]\s*)(.+)$/i.exec(
      text,
    );
  if (preambleMatch?.[1]) {
    text = preambleMatch[1];
  } else {
    const colonParts = text.split(/[:\-–]\s+/);
    if (colonParts.length >= 2) {
      const leftLower = colonParts[0].toLowerCase().trim();
      const leftLooksLikeMerchant = GROCERY_MERCHANT_KEYWORDS.some((kw) =>
        leftLower.includes(kw),
      );
      if (leftLooksLikeMerchant) {
        text = colonParts.slice(1).join(', ');
      }
    }
  }

  return text
    .split(/(?:,|;|\+|\n|\s&\s|\band\b)+/i)
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * Finds all catalog items mentioned in a single chunk (handles space-separated phrases
 * like "onion tomato potato" when the user didn't use commas).
 */
function extractMultipleCatalogMatches(chunk: string): CatalogItem[] {
  const originalLower = chunk.toLowerCase();
  const found: { item: CatalogItem; index: number }[] = [];
  const usedNames = new Set<string>();
  let remaining = originalLower;

  for (const entry of ALIAS_ENTRIES) {
    const match = entry.regex.exec(remaining);
    if (match) {
      if (!usedNames.has(entry.item.canonicalName)) {
        const originalMatch = entry.regex.exec(originalLower);
        found.push({
          item: entry.item,
          index: originalMatch ? originalMatch.index : Number.MAX_SAFE_INTEGER,
        });
        usedNames.add(entry.item.canonicalName);
      }
      remaining = remaining.replace(entry.regex, (m) => ' '.repeat(m.length));
    }
  }
  return found.sort((a, b) => a.index - b.index).map((f) => f.item);
}

/**
 * Parses a grocery transaction description into normalized pantry item candidates.
 *
 * Designed to be conservative: vague entries like `"Vegetables"` or `"BigBasket"`
 * return `items: []` and `needsReview: true` instead of inventing fake items.
 */
export function parseGroceryDescription(
  description: string,
  options?: { fallbackCategory?: PantryCategory },
): { items: ParsedPantryCandidate[]; needsReview: boolean; confidence: number } {
  const trimmed = (description || '').trim();
  if (!trimmed) {
    return { items: [], needsReview: true, confidence: 0 };
  }

  const lowerFull = trimmed.toLowerCase();
  const hasCookedSignal = COOKED_FOOD_EXCLUSIONS.some((kw) => lowerFull.includes(kw));

  const chunks = splitDescriptionChunks(trimmed);
  const candidates: ParsedPantryCandidate[] = [];
  const seenKey = new Set<string>();

  for (const chunk of chunks) {
    const { cleaned, parsedQty, price } = extractQuantityAndPrice(chunk);
    if (!cleaned) continue;

    const catalogMatch = matchCatalogItem(cleaned);

    if (catalogMatch) {
      // If user wrote e.g. "onion tomato potato" without commas, split cleanly
      const allMatches = !parsedQty ? extractMultipleCatalogMatches(cleaned) : [catalogMatch];

      for (const item of allMatches) {
        const dedupeKey = item.canonicalName.toLowerCase();
        if (seenKey.has(dedupeKey)) continue;
        seenKey.add(dedupeKey);

        const isCountFallbackUnit = parsedQty?.baseUnit === 'pcs' && item.defaultUnit !== 'pcs';
        candidates.push({
          canonicalName: item.canonicalName,
          pantryCategory: item.pantryCategory,
          quantity: parsedQty ? parsedQty.quantity : undefined,
          baseUnit: parsedQty
            ? isCountFallbackUnit
              ? 'pcs'
              : parsedQty.baseUnit
            : item.defaultUnit,
          rawQuantity: parsedQty?.rawQuantity,
          rawText: chunk,
          price: allMatches.length === 1 ? price : undefined,
          shelfLifeDays: item.shelfLifeDays,
          confidence: hasCookedSignal ? 0.45 : parsedQty ? 0.95 : 0.85,
          matchedCatalog: true,
          isStaple: Boolean(item.isStaple),
        });
      }
      continue;
    }

    // Non-catalog chunk: keep only if it's clearly a specific item with a quantity
    // (or a short clean phrase that isn't a generic merchant/category filler word)
    const lowerClean = cleaned.toLowerCase();
    const isGeneric =
      GENERIC_NON_ITEM_WORDS.has(lowerClean) ||
      lowerClean.split(' ').every((w) => GENERIC_NON_ITEM_WORDS.has(w) || /^\d+$/.test(w));

    if (!isGeneric && parsedQty && cleaned.length >= 2 && cleaned.length <= 40) {
      const cat = options?.fallbackCategory ?? 'GROCERIES';
      const title = cleaned
        .split(' ')
        .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
        .join(' ');
      const dedupeKey = title.toLowerCase();
      if (!seenKey.has(dedupeKey)) {
        seenKey.add(dedupeKey);
        candidates.push({
          canonicalName: title,
          pantryCategory: cat,
          quantity: parsedQty.quantity,
          baseUnit: parsedQty.baseUnit,
          rawQuantity: parsedQty.rawQuantity,
          rawText: chunk,
          price,
          shelfLifeDays: PANTRY_CATEGORY_META[cat].defaultShelfLifeDays,
          confidence: 0.6,
          matchedCatalog: false,
          isStaple: false,
        });
      }
    }
  }

  if (candidates.length === 0) {
    return { items: [], needsReview: true, confidence: 0.25 };
  }

  const avgConfidence =
    candidates.reduce((sum, c) => sum + c.confidence, 0) / candidates.length;
  const needsReview = hasCookedSignal || avgConfidence < 0.75;

  return {
    items: candidates,
    needsReview,
    confidence: Math.round(avgConfidence * 100) / 100,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// TRANSACTION CLASSIFIER
// ─────────────────────────────────────────────────────────────────────────────

export interface ClassifiedGroceryTransaction {
  transaction: Transaction;
  confidence: number;
  reason: 'TRACKED_CATEGORY' | 'CATEGORY_NAME' | 'MERCHANT_KEYWORD' | 'ITEM_KEYWORD';
  pantryAmount: number;
  categoryName?: string;
  fallbackPantryCategory: PantryCategory;
  matchedSplitIds: string[];
  parsedItems: ParsedPantryCandidate[];
  needsReview: boolean;
}

function guessPantryCategoryFromLabel(label: string): PantryCategory {
  const lower = label.toLowerCase();
  if (/veg|veggie|sabzi/.test(lower)) return 'VEGETABLES';
  if (/fruit/.test(lower)) return 'FRUITS';
  if (/non[- ]?veg|meat|chicken|fish|mutton|poultry|egg/.test(lower)) return 'NON_VEG';
  if (/dairy|milk|bakery|curd|paneer/.test(lower)) return 'DAIRY';
  if (/essential|household|clean|toilet|detergent/.test(lower)) return 'ESSENTIALS';
  return 'GROCERIES';
}

function isDiningCategoryName(name: string): boolean {
  const lower = name.toLowerCase();
  return DINING_CATEGORY_EXCLUSIONS.some((kw) => lower.includes(kw));
}

function isGroceryCategoryName(name: string): boolean {
  const lower = name.toLowerCase();
  if (isDiningCategoryName(lower)) return false;
  return GROCERY_CATEGORY_HINTS.some((kw) => lower.includes(kw));
}

/**
 * Determines whether a transaction is grocery/pantry-related and extracts
 * any identifiable line items. Split-aware and dining-out safe.
 */
export function classifyGroceryTransaction(
  tx: Transaction,
  categories: Category[],
  settings?: Partial<PantrySettings>,
): ClassifiedGroceryTransaction | null {
  if (tx.type !== 'EXPENSE') return null;

  const categoryMap = new Map(categories.map((c) => [c.id, c]));
  const trackedCatSet = new Set(settings?.trackedCategoryIds ?? []);
  const trackedSubSet = new Set(settings?.trackedSubCategoryIds ?? []);
  const hasExplicitTracking = trackedCatSet.size > 0 || trackedSubSet.size > 0;

  const pieces = getSplitPieces(tx);
  const matchedSplitIds: string[] = [];
  const matchedNotes: string[] = [];
  let matchedAmount = 0;
  let matchedReason: ClassifiedGroceryTransaction['reason'] | null = null;
  let primaryCategoryName: string | undefined;
  let fallbackCategory: PantryCategory = 'GROCERIES';

  // 1. Check split slices / category assignments
  for (let i = 0; i < pieces.length; i++) {
    const piece = pieces[i];
    const cat = categoryMap.get(piece.categoryId);
    const subCat = cat?.subCategories?.find((s) => s.id === piece.subCategoryId);
    const combinedLabel = [cat?.name, subCat?.name].filter(Boolean).join(' › ');
    const splitId = tx.isSplit && tx.splits?.[i]?.id ? tx.splits[i].id : undefined;

    const explicitlyMatched =
      (piece.subCategoryId && trackedSubSet.has(piece.subCategoryId)) ||
      trackedCatSet.has(piece.categoryId);

    if (explicitlyMatched) {
      matchedAmount += piece.amount;
      if (splitId) matchedSplitIds.push(splitId);
      if (piece.note) matchedNotes.push(piece.note);
      if (!matchedReason) {
        matchedReason = 'TRACKED_CATEGORY';
        primaryCategoryName = combinedLabel || cat?.name;
        fallbackCategory = guessPantryCategoryFromLabel(combinedLabel || piece.note || '');
      }
      continue;
    }

    if (!hasExplicitTracking && cat) {
      const catMatches = isGroceryCategoryName(cat.name);
      const subMatches = subCat ? isGroceryCategoryName(subCat.name) : false;
      if (catMatches || subMatches) {
        matchedAmount += piece.amount;
        if (splitId) matchedSplitIds.push(splitId);
        if (piece.note) matchedNotes.push(piece.note);
        if (!matchedReason) {
          matchedReason = 'CATEGORY_NAME';
          primaryCategoryName = combinedLabel || cat.name;
          fallbackCategory = guessPantryCategoryFromLabel(subCat?.name || cat.name);
        }
      }
    }
  }

  // 2. If not matched by category, inspect description carefully (only if not explicitly Dining Out)
  const desc = (tx.description || '').trim();
  const lowerDesc = desc.toLowerCase();
  const topCat = tx.categoryId ? categoryMap.get(tx.categoryId) : undefined;
  const isTopDining = topCat ? isDiningCategoryName(topCat.name) : false;
  const isCookedFood = COOKED_FOOD_EXCLUSIONS.some((kw) => lowerDesc.includes(kw));

  if (!matchedReason && desc && !isTopDining && !isCookedFood) {
    const merchantMatch = GROCERY_MERCHANT_KEYWORDS.some((kw) => lowerDesc.includes(kw));
    if (merchantMatch) {
      matchedReason = 'MERCHANT_KEYWORD';
      matchedAmount = tx.amount;
      primaryCategoryName = topCat?.name;
      fallbackCategory = guessPantryCategoryFromLabel(desc);
    } else {
      const parsedFromDesc = parseGroceryDescription(desc);
      if (parsedFromDesc.items.length > 0 && parsedFromDesc.items.some((i) => i.matchedCatalog)) {
        matchedReason = 'ITEM_KEYWORD';
        matchedAmount = tx.amount;
        primaryCategoryName = topCat?.name;
        fallbackCategory = parsedFromDesc.items[0].pantryCategory;
      }
    }
  }

  if (!matchedReason) return null;

  // Parse text: combine transaction description + any matched split notes
  const textToParse =
    tx.isSplit && matchedNotes.length > 0
      ? matchedNotes.join(', ')
      : desc;
  const parsed = parseGroceryDescription(textToParse, {
    fallbackCategory,
  });

  const baseConfidence =
    matchedReason === 'TRACKED_CATEGORY'
      ? 0.95
      : matchedReason === 'CATEGORY_NAME'
      ? 0.85
      : matchedReason === 'MERCHANT_KEYWORD'
      ? 0.78
      : 0.7;

  const finalConfidence =
    parsed.items.length > 0
      ? Math.round(((baseConfidence + parsed.confidence) / 2) * 100) / 100
      : Math.round(baseConfidence * 0.6 * 100) / 100;

  const needsReview =
    parsed.items.length === 0 || parsed.needsReview || matchedReason === 'ITEM_KEYWORD';

  return {
    transaction: tx,
    confidence: finalConfidence,
    reason: matchedReason,
    pantryAmount: matchedAmount || tx.amount,
    categoryName: primaryCategoryName,
    fallbackPantryCategory: fallbackCategory,
    matchedSplitIds,
    parsedItems: parsed.items,
    needsReview,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// QUICK-PICK & DISPLAY HELPERS
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Returns common quick-pick items for a pantry category, optionally prioritizing
 * items already present in the user's household history.
 */
export function getQuickPickItems(
  category?: PantryCategory,
  existingItems: PantryItem[] = [],
  limit: number = 10,
): CatalogItem[] {
  const pool = category
    ? PANTRY_CATALOG.filter((c) => c.pantryCategory === category)
    : PANTRY_CATALOG.filter((c) => c.isStaple);

  const existingNames = new Set(existingItems.map((i) => i.canonicalName.toLowerCase()));

  const sorted = [...pool].sort((a, b) => {
    const aKnown = existingNames.has(a.canonicalName.toLowerCase()) ? 1 : 0;
    const bKnown = existingNames.has(b.canonicalName.toLowerCase()) ? 1 : 0;
    if (aKnown !== bKnown) return bKnown - aKnown;
    const aStaple = a.isStaple ? 1 : 0;
    const bStaple = b.isStaple ? 1 : 0;
    return bStaple - aStaple;
  });

  return sorted.slice(0, limit);
}

export function findCatalogMatch(name: string): CatalogItem | undefined {
  return matchCatalogItem(name);
}

/**
 * Formats base-unit quantities nicely for humans:
 *   1500 g  -> "1.5 kg"
 *   500 g   -> "500 g"
 *   1000 ml -> "1 L"
 *   12 pcs  -> "12 pcs"
 */
export function formatPantryQuantity(
  quantity?: number,
  baseUnit?: PantryBaseUnit,
): string {
  if (quantity === undefined || quantity === null || !Number.isFinite(quantity)) {
    return '';
  }
  const q = roundQty(quantity);
  if (baseUnit === 'g') {
    return q >= 1000 ? `${roundQty(q / 1000)} kg` : `${q} g`;
  }
  if (baseUnit === 'ml') {
    return q >= 1000 ? `${roundQty(q / 1000)} L` : `${q} ml`;
  }
  if (baseUnit === 'pcs') {
    return `${q} ${q === 1 ? 'pc' : 'pcs'}`;
  }
  if (baseUnit === 'pack') {
    return `${q} ${q === 1 ? 'pack' : 'packs'}`;
  }
  return String(q);
}

export function getDaysSincePurchase(dateStr?: string, now: Date = new Date()): number | null {
  if (!dateStr) return null;
  const parsed = new Date(dateStr.length === 10 ? `${dateStr}T00:00:00` : dateStr);
  if (Number.isNaN(parsed.getTime())) return null;
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const purchaseDay = new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate());
  const diffMs = today.getTime() - purchaseDay.getTime();
  return Math.max(0, Math.floor(diffMs / 86_400_000));
}

export type FreshnessState = 'FRESH' | 'CHECK_SOON' | 'LIKELY_OUT' | 'UNKNOWN';

export function getFreshnessState(
  item: Pick<PantryItem, 'lastPurchasedDate' | 'defaultShelfLifeDays' | 'avgReorderDays' | 'pantryCategory' | 'status'>,
  now: Date = new Date(),
): { state: FreshnessState; daysSince: number | null; expectedDays: number } {
  const expectedDays =
    item.avgReorderDays ??
    item.defaultShelfLifeDays ??
    PANTRY_CATEGORY_META[item.pantryCategory].defaultShelfLifeDays;
  const daysSince = getDaysSincePurchase(item.lastPurchasedDate, now);

  if (item.status === 'OUT') {
    return { state: 'LIKELY_OUT', daysSince, expectedDays };
  }
  if (daysSince === null) {
    return { state: 'UNKNOWN', daysSince: null, expectedDays };
  }
  if (daysSince >= expectedDays) {
    return { state: 'LIKELY_OUT', daysSince, expectedDays };
  }
  if (daysSince >= Math.max(1, Math.floor(expectedDays * 0.7))) {
    return { state: 'CHECK_SOON', daysSince, expectedDays };
  }
  return { state: 'FRESH', daysSince, expectedDays };
}
