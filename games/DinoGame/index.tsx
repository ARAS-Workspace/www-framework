/**
 * The door of the game. Code outside this folder takes the component from here
 * ('@shared/games/DinoGame') and names no file of the folder by its own path.
 * What it gives is the game behind its lazy loader, which draws a loading
 * indicator until the browser has the script of the game. DinoGame.Lazy is the
 * same component, under the name pages call it by.
 */
export { default as DinoGame } from './DinoGameLazy';
