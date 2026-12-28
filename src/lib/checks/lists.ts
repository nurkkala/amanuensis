// Word lists the checks rely on. Everything here is deliberately conservative: a word is
// left out when both forms are right in one variety, or when it has another meaning.

/** Acronyms readers of technical prose don't need spelled out. */
export const KNOWN_ACRONYMS = new Set(
  `AI API APIS URL URLS URI HTML CSS JSON YAML XML PDF HTTP HTTPS CPU CPUS GPU GPUS RAM ROM ID IDS OK US USA UK EU UN NASA DNA RNA SQL CLI SDK USB IEEE ISO IEC RFC CSV SI AM PM AD BC BCE CE DC AC LED LCD TV PC PCS OS IP TCP UDP DNS SSH FTP UI UX IT HR CEO CTO CFO PHD MSC BSC FAQ FAQS DIY GPS WIFI SMS PIN PNG JPEG JPG GIF SVG ASCII UTF UTC GMT NIST ANSI DIN ASTM ETSI IETF W3C FDA EPA NATO WHO HIV AIDS PCR MRI CT NOTE BBC CNN IBM AWS PATH ISBN DOI NB PS QA VS LTD INC II III IV VI VII VIII IX XI XII XIII XIV XV LAN VPN TLS SSL IDE REST CRUD PR PRS CI CD TODO TBD TBC FIXME XXX TK MIT BSD GPL GNU LATEX X86 ARM WASM NPM DOM CDN SSD HDD GUI MB GB KB TB HZ KHZ MHZ GHZ KW MW KV DB JS TS`.split(/\s+/),
);

/** Capitals used for emphasis or as normative keywords, not acronyms. */
export const EMPHASIS = new Set(
  `SHALL SHOULD MAY MUST NOT WILL CAN AND OR ALL ANY NO YES NEVER ALWAYS ONLY NOTE WARNING CAUTION DANGER IMPORTANT TIP INFO THE A AN IS ARE IF THEN ELSE WHEN BEFORE AFTER ON OFF IN OUT TO DO BE TRUE FALSE NULL NONE HIGH LOW OPEN STOP START END NEW OLD READ WRITE PASS FAIL ERROR DEBUG GET PUT POST PATCH DELETE HEAD OPTIONS SELECT FROM WHERE JOIN INSERT UPDATE CREATE DROP TABLE REQUIRED OPTIONAL RECOMMENDED`.split(/\s+/),
);

/** Two-word forms whose closed form is the same noun. */
export const OPEN_OR_CLOSED = [
  "data set", "data base", "web site", "web page", "file name", "user name", "host name", "time stamp", "code base", "work flow", "life cycle", "white space", "key word", "tool chain", "data center", "data centre",
  "check list", "wave form", "firm ware", "micro controller", "micro processor", "band width", "name space", "sub system", "check sum", "time line", "through put", "work station", "work space", "work book", "road map", "back end", "front end",
  "over view", "meta data", "touch screen", "smart phone", "head phone", "flow chart", "path name", "class room", "text book", "course work", "home work", "care giver", "health care", "ground water", "waste water",
];

/** Hyphenated words that differ in meaning from the closed form. */
export const HYPHEN_MATTERS = new Set(["resign", "recover", "reform", "resent", "resort", "recreate", "recreation", "represent", "retreat", "release", "remark", "coop", "unionized", "unionised", "relay", "redress", "reserve", "recount", "repress", "reprove", "multiply", "overall", "prefix", "prefixes", "extract", "online", "offline", "setup", "followup", "checkin", "login", "logon", "backup", "startup", "shutdown", "lookup", "signup", "signin", "makeup", "takeoff", "breakdown", "rollout", "buildup"]);

/** Names with fixed capitals; the lower-case form in prose is a slip once the right one is used. */
export const PROPER = ["Python", "Linux", "Kubernetes", "Docker", "Bluetooth", "Ethernet", "Windows", "Markdown", "Pandoc", "Unix", "Debian", "Ubuntu", "Terraform", "Ansible", "Jenkins", "Excel", "Gaussian", "Bayesian", "Boolean", "Newtonian", "Euclidean", "English", "French", "German", "Spanish", "European", "American", "British"];
/** …but these are ordinary words too. */
export const PROPER_AMBIGUOUS = new Set(["windows", "excel", "boolean", "markdown"]);

// ------------------------------------------------------------------ British and American

type Pair = [uk: string, us: string];
const PAIRS: Pair[] = [];
const add = (uk: string, us: string, endings = "") => {
  for (const e of ["", ...endings.split(" ").filter(Boolean)]) PAIRS.push([uk + e, us + e]);
};
const only = (uk: string, us: string, endings: string) => {
  for (const e of endings.split(" ")) PAIRS.push([uk + e, us + e]);
};
for (const s of ["behavi", "col", "fav", "flav", "harb", "hon", "neighb", "vap", "lab", "tum", "endeav", "arm", "rig", "rum", "sav", "vig", "hum", "od", "parl", "clam", "cand", "splend", "disfav", "discol"])
  add(`${s}our`, `${s}or`, "s");
for (const s of ["col", "fav", "flav", "harb", "hon", "lab", "endeav", "arm", "discol"]) only(`${s}our`, `${s}or`, "ed ing");
only("neighbour", "neighbor", "ing hood hoods");
only("favour", "favor", "ite ites able ably");
only("behaviour", "behavior", "al ally");
only("colour", "color", "ful less");
only("honour", "honor", "able");
for (const s of ["cent", "fib", "lit", "calib", "lust", "spect", "meag", "millilit"]) add(`${s}re`, `${s}er`, "s");
for (const s of ["kilo", "milli", "centi", "nano"]) add(`${s}metre`, `${s}meter`, "s");
PAIRS.push(["centred", "centered"], ["centring", "centering"]);
for (const s of ["anal", "paral", "catal", "hydrol", "electrol"]) only(`${s}ys`, `${s}yz`, "e ed er ers ing");
for (const s of ["travel", "label", "model", "signal", "channel", "tunnel", "fuel", "level", "marvel", "counsel", "panel", "spiral", "initial", "unravel", "bevel"]) only(`${s}l`, s, "ed ing");
only("travell", "travel", "er ers");
add("defence", "defense", "s");
add("offence", "offense", "s");
add("grey", "gray", "s");
add("mould", "mold", "s ed ing");
add("plough", "plow", "s ed ing");
add("manoeuvre", "maneuver", "s");
add("sceptic", "skeptic", "s al ally ism");
add("aluminium", "aluminum");
add("ageing", "aging");
add("skilful", "skillful", "ly");
add("fulfilment", "fulfillment");
add("enrolment", "enrollment", "s");
add("haemoglobin", "hemoglobin");
add("paediatric", "pediatric", "s");
add("anaesthesia", "anesthesia");
add("anaesthetic", "anesthetic", "s");
add("oestrogen", "estrogen", "s");
add("oesophagus", "esophagus");
add("foetus", "fetus", "es");
PAIRS.push(["practised", "practiced"], ["practising", "practicing"], ["jewellery", "jewelry"]);

const IZE = `organ real recogn optim minim maxim util standard summar character emphas normal initial final general special visual synchron serial prior categor custom author apolog critic central local global modern neutral ideal harmon digit token parameter random regular stabil symbol formal container vector quant crystall polymer oxid ion memor hospital capital virtual sanit popular personal synthes hypothes rational parallel material equal penal mobil steril magnet polar linear discret sensit immun fertil modular commercial industrial reorgan revital legal scrutin familiar public subsid`.split(" ");
const IZE_PAIRS: Pair[] = [];
for (const s of IZE) {
  const t = s === "prior" ? "priorit" : s;
  for (const e of ["e", "ed", "es", "ing", "er", "ers", "ation", "ations", "able"]) IZE_PAIRS.push([`${t}is${e}`, `${t}iz${e}`]);
}

/** British form -> American form, apart from -ise/-ize. */
export const UK_TO_US = new Map(PAIRS);
export const US_TO_UK = new Map(PAIRS.map(([uk, us]) => [us, uk]));
export const ISE_TO_IZE = new Map(IZE_PAIRS);
export const IZE_TO_ISE = new Map(IZE_PAIRS.map(([s, z]) => [z, s]));

// ------------------------------------------------------------------ units

export interface Unit {
  /** Canonical symbol. */
  symbol: string;
  dimension: string;
  system: "metric" | "imperial" | "";
}
const U = (list: string, dimension: string, system: Unit["system"] = "metric") => list.split(" ").map((symbol) => ({ symbol, dimension, system }));
export const UNITS: Unit[] = [
  ...U("nm µm μm mm cm km m", "length"),
  ...U("ft inches inch yd mi miles feet", "length", "imperial"),
  ...U("mg kg µg μg g", "mass"),
  ...U("lb lbs oz pounds ounces", "mass", "imperial"),
  ...U("°C", "temperature"),
  ...U("°F", "temperature", "imperial"),
  ...U("mL ml L", "volume"),
  ...U("gal gallons", "volume", "imperial"),
  ...U("kPa MPa GPa Pa", "pressure"),
  ...U("psi", "pressure", "imperial"),
  ...U("km/h m/s", "speed"),
  ...U("mph ft/s", "speed", "imperial"),
  ...U("ns µs μs ms s min hr h", "time", ""),
  ...U("Hz kHz MHz GHz", "frequency", ""),
  ...U("mV kV V", "voltage", ""),
  ...U("mA µA μA", "current", ""),
  ...U("mW kW MW W Wh kWh", "power", ""),
  ...U("kΩ MΩ Ω", "resistance", ""),
  ...U("KiB MiB GiB TiB kB KB MB GB TB", "data", ""),
  ...U("kbps Mbps Gbps", "rate", ""),
  ...U("dB dBm rpm ppm kJ mol mmol", "other", ""),
];

/** Words a requirement can't be tested against. */
export const VAGUE = ["fast", "quick", "quickly", "robust", "user-friendly", "user friendly", "easy to use", "intuitive", "seamless", "seamlessly", "efficient", "efficiently", "adequate", "adequately", "sufficient", "sufficiently", "appropriate", "appropriately", "as appropriate", "if possible", "where possible", "as needed", "if necessary", "reasonable", "reasonably", "timely", "in a timely manner", "minimal", "flexible", "state-of-the-art", "state of the art", "etc", "and so on", "high quality", "high-quality", "easily", "and/or"];

export const SMALL_WORDS = new Set("a an and as at but by for from if in into nor of off on onto or per so the to up via vs with yet is it its".split(" "));
