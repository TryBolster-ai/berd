/** True while a word is being put together in Japanese or Chinese input, where
    Enter confirms the word. Safari and the Mac app say so only by the key code. */
export const isComposing = (e: React.KeyboardEvent) =>
  e.nativeEvent.isComposing || e.keyCode === 229;
