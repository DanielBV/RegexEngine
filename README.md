# Regex Engine
A regex engine based on NFA. The project also includes a webpage to visualize the generated NFA and test the results: https://danielbv.github.io/RegexEngine/.

> Disclaimer: This project is for educational projects and shouldn't be used in real development.

## Usage
First match:
```
const regex = new NFARegex("[a-zA-Z][a-zA-Z0-9_]*");
const match = regex.findFirstMatch("   myVar  ");
console.log(match.group(0)); //myVar
``` 
All matches:
```
const regex = new NFARegex("[a-zA-Z][a-zA-Z0-9_]*");
const matches = regex.findAllMatches("Remember Alf? He’s back, in pog form.");
console.log(matches.map(x => x.group(0))); //  [ "Remember", "Alf", "He", "s", "back", "in", "pog", "form" ]
``` 

If the regex is invalid it'll throw a parsing error.

## Tests
The tests are built with jest.
``` 
npm run test
```

## Lexer
The engine can also be used as a tokenizer. A `Lexer` takes an ordered list of token rules (a name and a pattern written with the syntax below), combines them into a single NFA and splits the input into tokens:
```
import { Lexer } from "./src/lexer";

const lexer = new Lexer([
    { name: "CONST", pattern: "const" },
    { name: "NUMBER", pattern: "\\d+" },
    { name: "IDENTIFIER", pattern: "[a-zA-Z]\\w*" },
    { name: "WS", pattern: " +" },
]);
lexer.tokenize("const x 42").map(t => `${t.type}:${t.text}`);
// [ "CONST:const", "WS: ", "IDENTIFIER:x", "WS: ", "NUMBER:42" ]
```
There is a page to watch it work step by step, with the rules written as a grammar: `/lexerAnimation.html`.

How it behaves:
* **Maximal munch**: at each position the rule that matches the longest text wins, so `constant` is one `IDENTIFIER` and not `CONST` followed by `ant`.
* **Priority**: if several rules match the same longest text, the one declared first wins. List keywords before the identifier rule.
* **No match**: if no rule matches at some position (or the longest match is empty) `tokenize` throws a `LexerError` with `pos`, `line` and `column`.
* **Invalid rules**: an empty name, an empty pattern or a pattern with a syntax error throws a `LexerRuleError` that names the rule.
* **Anchors are literals**: `^` and `$` in a token pattern match the characters `^` and `$` (inside `[^...]` the `^` still negates). A lexer already knows where each token starts, so anchors have no use.
* **Captures and laziness**: groups work, but they aren't reported, and lazy quantifiers behave like greedy ones because the longest match always wins.
* `.` doesn't match line breaks, so a rule is needed for them (a real newline character is a valid pattern).

Known limitation: the input is read by UTF-16 code unit, so a character outside the Basic Multilingual Plane (an emoji, for instance) is seen as two characters. The regex engine has the same limitation.

### Defining the rules with a grammar
Instead of a list of name and pattern pairs, the rules can be written in a small ANTLR4-like language:
```
import { Lexer } from "./src/lexer";

const lexer = Lexer.fromGrammar(`
fragment DIGIT : [0-9] ;
CONST  : 'const' ;
NUMBER : DIGIT+ ('.' DIGIT+)? ;
IDENT  : [a-zA-Z_] [a-zA-Z_0-9]* ;
STRING : '"' [a-z ]* '"' ;
WS     : [ \t\r\n]+ -> skip ;
`);
lexer.tokenize('const x = 3.14');  // WS is skipped, so no whitespace tokens
```
It is only a different way to write the same rules: the grammar is translated to the regex patterns the engine already understands, and nothing in the engine changes. Rule order is priority, and the longest match wins, exactly like ANTLR.

| Syntax | Meaning |
|---|---|
| `// comment`, `/* comment */` | Comments |
| `NAME : ... ;` | A token rule |
| `fragment NAME : ... ;` | A reusable piece, declared before it is used. It is inlined and never produces a token |
| `'text'` | A literal (escapes: `\n \r \t \\ \'`) |
| `[a-z0-9_]` | A set with ranges. Inside it `\d \w \s` and the escapes `\] \[ \- \^` work |
| `.` | Any single character |
| `( ... )`, `a | b` | Groups and alternation |
| `* + ?` and `*? +? ??` | Quantifiers, greedy and lazy |
| `-> skip` | The rule matches (and takes part in longest match and priority) but produces no token |

Mistakes are reported as a `GrammarError` with `line` and `column`. `new Lexer(rules)` still works, and a rule can also be marked `skip: true`.

Things worth knowing:
* `.` also matches line breaks, like in ANTLR. The engine's own `.` doesn't, so the translation adds `\n` and `\r` explicitly.
* Known limitations, rejected with an error that says so: negation (`~[abc]`, `~'a'`) is not supported yet, and a literal `|` can't be matched at all (the engine has no escape for it and doesn't allow it inside a set).
* Not supported: ANTLR commands other than `skip` (`type`, `channel`, modes), actions, predicates and `{n,m}`.


### The lexer page
`/lexerAnimation.html` takes a grammar and some input and shows how the combined NFA tokenizes it, one step at a time:
* The grammar editor marks mistakes where they are, and gives each rule a colored dot. Rules still alive at the current step are highlighted.
* The input is tinted by token, with the current token underlined and the character being read marked.
* "Why this token" explains each step: which rules are alive, which have been ruled out, and which one wins (the longest match, then the earliest rule).
* A timeline with a tick per token, play and pause, and keyboard shortcuts (`←` `→` `Space` `Home` `End`).
* The automaton can be zoomed (wheel, pinch, buttons) and panned (drag) in place, shown full screen, and downloaded as PNG.
* The grammar and the input are stored in the URL, so a link shares exactly what you see.

## About the page
This project includes a page to test and visualize the regex. 
![Regex engine page](./img/page.png)
It also has an animation page (`/animation.html`) to visualize the NFA in action, and a lexer animation page (`/lexerAnimation.html`).
![Regex engine working animation](./img/animation.gif)


### Built with
* React
* React-bootstrap
* Monaco  - Input editor
* Viz.js - To create the NFA diagrams

### Execute the web
```
npm install
npm start
```

### Generate a static site
The main reason I did the engine in Javascript was to be able to create a static site and publish it on github pages.
The project has github actions configured to generate the page automatically when it detects a push in the main branch.

To build the page manually, run:
``` 
npm run build
``` 

## About the implementation
I intend to do several blog posts about the implementation of the regex engine. I'll update this with the links when it's ready.

## Supported syntax
### Character classes
Character classes match a set of characters:
* `.`: Match any single character (except linebreaks).
* `\d`: Match a single digit.
* `\D`: Match any single character that isn't a digit.
* `\w`: Match any word character (`[A-Za-z0-9_]`)
* `\W`: Match any character that isn't a word character (`[^A-Za-z0-9_]`)
* `\s`: Matches a single whitespace character
* `\S`: Matches any single non-whitespace character
* `[ab]`: Matches `a` or `b`
* `[a-z]`: Matches any single character between `a` and `z`.
* `[a-zA-Z_]`: Matches the character `_` or any single character that is inside the ranges `a-z` and `A-Z`
* `[^a-zA-Z_]`: Matches any single character that isn't `_` and isn't inside the ranges `a-z` and `A-Z`

### Quantifiers
Quantifiers specify how many times a part of the regular expression should be repeated.
* `*` – match zero or more times
* `+` – match one or more times
* `?` – match zero or one time

Quantifiers are greedy by default, so they'll match as much input as they can. To make them lazy add a `?` at the end: `*?`, `+?` and `??`

> A regex like `.*(\w+).*` would fail to capture complete words because `.*` is greedy. For the input `aaa` the regex `(\w+)` would 
> only match one `a`. To fix this make both `.*` lazy: `.*?(\w+).*?`

### Capturing groups
Capturing groups allow to extract the part of the input that matched the group. 
To create a capturing group just enclose a subexpression between parenthesis: `(subexpression)`

<table>
  <tr>
    <td><b>Regex<b></td>
    <td><code>(\w+)@(\w+)\.(\w+)</code></td>
  </tr>
  <tr>
    <td><b>Input<b></td>
    <td><code>myemail@gmail.com</code></td>
  </tr>
  <tr>
    <td><b>Result<b></td>
    <td> 
        Group 0: <code>myemail@gmail.com</code><br>
        Group 1: <code>myemail</code><br>
        Group 2: <code>gmail</code><br>
        Group 3: <code>com</code><br>
    </td>
  </tr>
</table>

The group 0 always contains the full text that matched. To access the value of the groups do `match.group(name)`. You can also set a name for 
the group instead of a increasing number using `(?<name>subexpression)` :
<table>
  <tr>
    <td><b>Regex<b></td>
    <td><code>(?&#60;user>\w+)@(?&#60;domain>\w+)\.(?&#60;extension>\w+)<code></td>
  </tr>
  <tr>
    <td><b>Input<b></td>
    <td><code>myemail@gmail.com</code></td>
  </tr>
  <tr>
    <td><b>Result<b></td>
    <td>
        Group 0: &nbsp&nbsp&nbsp&nbsp&nbsp&nbsp&nbsp&nbsp&nbsp&nbsp&nbsp&nbsp&nbsp <code>myemail@gmail.com</code><br>
        Group user: &nbsp&nbsp&nbsp&nbsp&nbsp&nbsp&nbsp&nbsp <code>myemail</code><br>
        Group domain: &nbsp&nbsp <code>gmail</code><br>
        Group extension: <code>com</code><br>
    </td>
  </tr>
</table>

If you want to group a expression but don't want to capture it, use a non capturing group `(?:subexpression)`
<table>
  <tr>
    <td><b>Regex<b></td>
    <td><code>(?:a+)(b+)<code></td>
  </tr>
  <tr>
    <td><b>Input<b></td>
    <td><code>aaabbb</code></td>
  </tr>
  <tr>
    <td><b>Result<b></td>
    <td> 
        Group 0: <code>aaabbb</code><br>
        Group 1: <code>bbb</code>
    </td>
  </tr>
</table>

## Alternation:
* `a|b`: Matches `a` or `b`

## Character escapes
There are multiple characters that have a special meaning. If instead you want to match that especific character you can escape it:
* `.`: Matches any character (except line breaks)
* `\.`: Matches the dot character

## Anchors
Anchors are a bit weird because they don't match characters. Instead they match positions:
* `^`: Matches the beginning of the string
* `$`: Matches the end of the string

Note: Some regex engines have multiline modes, in which the meaning of these anchors get expanded. Sadly this engine hasn't that mode :(.

**Without anchors**:
<table>
  <tr>
    <td><b>Regex (findAllMatches)<b></td>
    <td><code>\d+</code></td>
  </tr>
  <tr>
    <td><b>Input<b></td>
    <td><code>10 20 30</code></td>
  </tr>
  <tr>
    <td><b>Result<b></td>
    <td> 
        Match 0: <code>10</code><br>
        Match 1: <code>20</code><br>
        Match 1: <code>30</code>
    </td>
  </tr>
</table>

**With ^ anchor**:
<table>
  <tr>
    <td><b>Regex (findAllMatches)<b></td>
    <td><code>^\d+</code></td>
  </tr>
  <tr>
    <td><b>Input<b></td>
    <td><code>10 20 30</code></td>
  </tr>
  <tr>
    <td><b>Result<b></td>
    <td> 
        Match 0: <code>10</code>
    </td>
  </tr>
</table>

**With $ anchor**:
<table>
  <tr>
    <td><b>Regex (findAllMatches)<b></td>
    <td><code>\d+$</code></td>
  </tr>
  <tr>
    <td><b>Input<b></td>
    <td><code>10 20 30</code></td>
  </tr>
  <tr>
    <td><b>Result<b></td>
    <td> 
        Match 0: <code>30</code>
    </td>
  </tr>
</table>


## Nice things I could add but probably won't
- Allow character classes inside `[]`. For example: `[\w]+`
- `{n}`, `{n,}` and `{n,m}` quantifiers
- Backreferences (might be relatively easy if I change the matchers to decide how much input it consumes and giving it access to the memory)
- Multiple modes (case insensitive, multiline)
- Unicode escaping

## License
Distributed under the MIT License. See LICENSE.md for more information.