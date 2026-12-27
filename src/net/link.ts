/** The way to the other players in a room, whatever carries it: a socket in the game, a list in the tests. */
export interface Link {
  /** To everybody, the sender included. All players get these in the same order. */
  toAll(body: string): void
  toOthers(body: string): void
  toOne(player: number, body: string): void
}
