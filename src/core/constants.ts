/**
 * Numbers that code reads millions of times, in an object that has nothing to do with any other. V8 gives objects that are written alike
 * one hidden layout. As soon as one of them gets a fraction where another has a whole number, the layout is given up, and whatever was
 * compiled for it is thrown away. It is compiled anew for the same old layout, and thrown away again, hundreds of times. Here every
 * object gets a layout of its own. See "Speed" in docs/design/structure.md.
 */
export const constants = <const T extends object>(values: T): Readonly<T> => Object.assign(new (class {})(), values)
