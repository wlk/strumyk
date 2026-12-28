/**
 * Names for rooms and their passwords: four plain words like `fast-spring-duck-sings`, easy to read out to somebody.
 * Each list has 128 words, so one byte of chance picks a word without preferring any: 268 million names in all. Three
 * words were only two million, too few for a room that anybody may enter who guesses its name.
 */
const LOOKS = [
  'fast', 'slow', 'calm', 'quiet', 'soft', 'bright', 'dark', 'pale', 'warm', 'cool', 'cold', 'mild', 'wild', 'tame', 'shy', 'bold',
  'brave', 'kind', 'glad', 'merry', 'jolly', 'happy', 'sunny', 'misty', 'foggy', 'rainy', 'snowy', 'windy', 'dusty', 'mossy', 'leafy', 'grassy',
  'sandy', 'rocky', 'muddy', 'stony', 'woody', 'ferny', 'reedy', 'dewy', 'frosty', 'icy', 'wet', 'dry', 'deep', 'shallow', 'wide', 'narrow',
  'long', 'short', 'tall', 'small', 'little', 'big', 'great', 'tiny', 'round', 'flat', 'steep', 'low', 'high', 'old', 'young', 'new',
  'early', 'late', 'first', 'last', 'green', 'blue', 'red', 'brown', 'grey', 'white', 'black', 'golden', 'silver', 'amber', 'copper', 'rusty',
  'tawny', 'olive', 'ruddy', 'dusky', 'dim', 'clear', 'clean', 'fresh', 'sweet', 'sharp', 'smooth', 'rough', 'light', 'heavy', 'thin', 'thick',
  'loose', 'still', 'steady', 'swift', 'quick', 'nimble', 'sleepy', 'drowsy', 'hungry', 'lucky', 'plain', 'proud', 'humble', 'gentle', 'tender', 'simple',
  'hidden', 'secret', 'lonely', 'silent', 'crooked', 'twisted', 'tangled', 'broken', 'fallen', 'frozen', 'sunken', 'drifting', 'wandering', 'roaming', 'resting', 'dancing',
] as const

const PLACES = [
  'spring', 'summer', 'autumn', 'winter', 'morning', 'evening', 'night', 'dawn', 'dusk', 'noon', 'river', 'stream', 'brook', 'creek', 'pond', 'lake',
  'pool', 'marsh', 'bog', 'fen', 'moor', 'heath', 'meadow', 'field', 'forest', 'wood', 'grove', 'glade', 'thicket', 'hedge', 'orchard', 'garden',
  'hill', 'ridge', 'valley', 'dale', 'glen', 'ravine', 'gorge', 'cliff', 'crag', 'ledge', 'slope', 'bank', 'shore', 'beach', 'island', 'bay',
  'cove', 'cape', 'ford', 'bridge', 'mill', 'weir', 'dam', 'path', 'trail', 'track', 'lane', 'gate', 'stile', 'fence', 'wall', 'tower',
  'ruin', 'cave', 'nest', 'den', 'moss', 'fern', 'reed', 'rush', 'sedge', 'ivy', 'nettle', 'bramble', 'clover', 'thistle', 'heather', 'birch',
  'alder', 'willow', 'beech', 'oak', 'elm', 'ash', 'pine', 'spruce', 'larch', 'maple', 'linden', 'rowan', 'poplar', 'aspen', 'yew', 'holly',
  'elder', 'cedar', 'root', 'bark', 'twig', 'branch', 'leaf', 'bud', 'acorn', 'cone', 'berry', 'seed', 'stone', 'pebble', 'gravel', 'sand',
  'clay', 'mud', 'frost', 'snow', 'ice', 'rain', 'mist', 'fog', 'cloud', 'wind', 'breeze', 'storm', 'shadow', 'moon', 'star', 'ember',
] as const

const CREATURES = [
  'duck', 'otter', 'beaver', 'heron', 'kingfisher', 'trout', 'frog', 'toad', 'newt', 'deer', 'stag', 'doe', 'fawn', 'boar', 'fox', 'badger',
  'hare', 'rabbit', 'squirrel', 'hedgehog', 'mole', 'vole', 'mouse', 'shrew', 'bat', 'owl', 'hawk', 'kite', 'eagle', 'falcon', 'buzzard', 'raven',
  'crow', 'rook', 'jackdaw', 'magpie', 'jay', 'cuckoo', 'dove', 'pigeon', 'thrush', 'robin', 'wren', 'finch', 'sparrow', 'tit', 'lark', 'swallow',
  'martin', 'starling', 'blackbird', 'nuthatch', 'woodpecker', 'wagtail', 'dipper', 'warbler', 'goose', 'swan', 'crane', 'stork', 'grebe', 'coot', 'moorhen', 'teal',
  'mallard', 'gull', 'tern', 'snipe', 'plover', 'lapwing', 'curlew', 'pheasant', 'partridge', 'quail', 'grouse', 'wolf', 'lynx', 'bear', 'elk', 'moose',
  'bison', 'marten', 'weasel', 'stoat', 'polecat', 'mink', 'dormouse', 'lizard', 'snake', 'adder', 'turtle', 'snail', 'slug', 'beetle', 'ant', 'bee',
  'wasp', 'moth', 'butterfly', 'dragonfly', 'mayfly', 'cricket', 'spider', 'worm', 'pike', 'perch', 'carp', 'bream', 'roach', 'minnow', 'eel', 'salmon',
  'crayfish', 'mussel', 'ladybird', 'firefly', 'hornet', 'gnat', 'midge', 'cicada', 'lamb', 'goat', 'pony', 'horse', 'donkey', 'calf', 'hen', 'ram',
] as const

const DEEDS = [
  'sings', 'hums', 'whistles', 'whispers', 'murmurs', 'mumbles', 'chatters', 'chirps', 'calls', 'answers', 'laughs', 'giggles', 'smiles', 'grins', 'yawns', 'sighs',
  'sleeps', 'dozes', 'naps', 'snores', 'dreams', 'wakes', 'blinks', 'winks', 'nods', 'greets', 'waves', 'waits', 'listens', 'watches', 'looks', 'gazes',
  'walks', 'strolls', 'marches', 'hikes', 'runs', 'races', 'jogs', 'trots', 'gallops', 'skips', 'hops', 'jumps', 'leaps', 'climbs', 'crawls', 'creeps',
  'swims', 'dives', 'paddles', 'floats', 'sails', 'bathes', 'bobs', 'splashes', 'flies', 'flaps', 'glides', 'hovers', 'flutters', 'lands', 'swoops', 'circles',
  'digs', 'builds', 'carries', 'gathers', 'collects', 'stacks', 'sorts', 'counts', 'finds', 'seeks', 'hides', 'follows', 'guides', 'travels', 'returns', 'arrives',
  'eats', 'nibbles', 'munches', 'feasts', 'drinks', 'sips', 'tastes', 'sniffs', 'snacks', 'picnics', 'shares', 'gives', 'brings', 'borrows', 'trades', 'saves',
  'plays', 'juggles', 'spins', 'twirls', 'rolls', 'tumbles', 'slides', 'swings', 'sways', 'balances', 'stretches', 'wiggles', 'shivers', 'sneezes', 'tiptoes', 'stumbles',
  'studies', 'scribbles', 'draws', 'paints', 'mends', 'weaves', 'carves', 'learns', 'teaches', 'thinks', 'wonders', 'remembers', 'forgets', 'guesses', 'ponders', 'believes',
] as const

export const WORD_LISTS: readonly (readonly string[])[] = [LOOKS, PLACES, CREATURES, DEEDS]

/**
 * What a name looks like. The relay accepts nothing else as the name of a room. Names once had three words, and links
 * that were sent, saved walks and passwords of rooms still have them.
 */
const NAME = /^[a-z]{2,12}(?:-[a-z]{2,12}){2,3}$/
export const isName = (text: unknown): text is string => typeof text === 'string' && NAME.test(text)

/** One word from each list, picked by one byte each. */
export const nameFrom = (bytes: ArrayLike<number>): string =>
  WORD_LISTS.map((words, n) => words[(bytes[n] ?? 0) % words.length]!).join('-')

/** A new name that nobody can guess: for a room, or for its password. */
export const randomName = (): string => nameFrom(crypto.getRandomValues(new Uint8Array(WORD_LISTS.length)))
