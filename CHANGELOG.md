
# Changelog
# Unreleased
* The main tool and the animation pages now share the design of the lexer page: same app bar (name, version, navigation), panes, pan/zoom diagram with PNG download and full screen, and timeline. Bootstrap is no longer used by any page.
    * Main tool: matches are listed and colored, selecting one shows its groups; invalid regexes show the parser message.
    * Animation: play/pause with speed, a timeline with ticks for dead ends and matches, a sentence explaining each step, and the progress through the text.
    * Both pages offer examples and keep the regex and text in the URL so a link can be shared.
# 1.7.0
* The lexer page (`/lexerAnimation.html`) now takes the rules as a grammar (see 1.6.0) instead of a name and pattern table, and explains every step ("why this token"): which rules are alive, which were ruled out and which one wins.
    * Tokens are tinted per rule in the input, rules get a colored dot in the editor, and there is a timeline with a tick per token and keyboard shortcuts.
    * The automaton can be zoomed and panned in place (wheel, pinch, buttons and keys), shown full screen and downloaded as PNG.
    * Grammar mistakes are marked in the editor, a failed diagram render shows its error, and the grammar and input are stored in the URL so a link can be shared.
# 1.6.0
* Lexer rules can now be written in a small ANTLR4-like language with `Lexer.fromGrammar(text)`. It is only a translation to the regex patterns the engine already supports: literals, sets, fragments, groups, alternation, quantifiers and `-> skip`. `.` also matches line breaks, like in ANTLR. Negation (`~`) and a literal `|` are not supported yet and are rejected with an error.
* A token rule can be marked `skip: true`: it takes part in longest match and priority but produces no token.
* Grammar mistakes are reported as a `GrammarError` with line and column.
# 1.5.0
* Added a lexer (`src/lexer`): builds one combined NFA from an ordered list of token rules and tokenizes with maximal munch, breaking ties by rule order.
    * `^` and `$` in a token pattern are matched as literal characters (a lexer has no use for anchors).
    * `LexerError` reports `pos`, `line` and `column`; invalid rules throw a `LexerRuleError` naming the rule.
* Added the lexer animation page (`/lexerAnimation.html`) with a button to download the combined NFA as PNG.
* Rewrote the project to TypeScript and added a pull request workflow that runs the typecheck and the tests.
# 1.4.4
* Minor path: The label of start of input transitions was shown as `$` instead of `^`
# 1.4.3
* Refactored groups to avoid treating group 0 as a special group.
    * Now the first and last nodes of the NFA always start and end group 0.
# 1.4.2 
* Changed the way `+` quantifier was translated to NFA. Previously I defined `a+` as `aa*`, but this is unnecessary and duplicates states. It's easier to just do the 
same pattern as a `*` but without the epsilon transition from init to end.
* Refactoring
# 1.4.1
* Added warning to the animation page that states the animation only works for a single computation
* Fixed bug that caused that didn't allowed the user to empty the regex input due to a null exception.
* Fixed bug that cause the string input to disappear if the user wrote something before writing a regex and then added the regex
* Refactors and cleaning

# 1.4.0
* Added the animation page (it was programmed kind of quickly so it still needs some cleaning)

## 1.3.4
* Fixed bug with `findAllMatches` with zero or more quantifier. The algorithm paused if it succeded but the cursor didn't move to avoid 
getting stuck in infinite loops with lazy patterns (`(a*?)`, see v1.3.2) but it didn't take into account that for the pattern `a*`
and a string `aba`, it matched the first `a`, then it matches in between `a` and `b` without moving the cursor. Now if the cursor doesn't move
it automatically moves to the next position. And the engine only returns matchers of at least one character.

## 1.3.3
* Removed trim() in non-empty check for regex and text input. This way `    ` is considered a valid regex.
* The result label is no longer sticky
* Small refactors and cleaning
* Made a decent README
* Added MIT license

## 1.3.2 
* Fixed bug with `findAllMatches` when the regex was fully lazy. For example `.*?`.
    Since the regex didn't consume any token, the input didn't progressed and the program was stuck in an eternal loop.
* Moved changelog to its own file
## 1.3.1
* Fixed bug with nested capturing groups creating more groups that in should
For example `((a))+` created 3 groups instead of two, where the second group was split between the two qX a-> qY.
So instead of
- q0: Starts [1,2]
- q1: Ends [1,2]
- q3: Starts  [1,2]
- q4: Ends [1,2]

It was generating: 

- q0: Starts [1,2]
- q1: Ends [1,2]
- q3: Starts  [1,3]
- q4: Ends [1,3]
* Now the generated NFA do not skip numbers. Previously due to how two NFA were created separated and then appended one state was always removed.
  After the change the initial state of the appended NFA is still removed but its name coincides with the union state, so for the end user 
  is like no state was removed.
## 1.3.0
* Updated regex backtracking algorithm to allow not consuming the whole input.
    * Previously every regex had implicitly a end of input anchor (`regex$`)
        * This means that the regex `a` didn't find any match in the input `aa`. Now it matches the first `a`.
* Added class `NFARegex` to abstract the regex parsing and NFA creation.
    * Includes the methods `findFirstMatch` and `findAllMatches`.
* Replaced the input textarea with monaco editor. 
    * Added highlighting of the matches
    * Now the 'Results' panel shows the groups of the selected match. You can click on a match to select it.
        * This was ~~plagiarized~~ inspired by https://regexr.com/
## 1.2.0
* Added named capturing groups
* Added non capturing groups
* Added negated character classes
## 1.1.0
* Added lazy quantifiers (`*?`, `+?` and `??`)

## 1.0.0
* Created base engine
