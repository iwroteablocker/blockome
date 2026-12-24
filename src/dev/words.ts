/**
 * Dev builds only: words a capture may always print, because they are markup, library or route
 * vocabulary and name nobody. Anything else must come from Erome's own static files.
 */

import { SITE_PAGES } from "../erome/links";

const HTML = `html head body title meta link script style noscript template base div span p a br hr
img picture source video audio track canvas svg path g use defs circle rect line polyline polygon
iframe embed object param form input button select option optgroup textarea label fieldset legend
datalist output progress meter details summary dialog menu nav header footer main section article
aside h1 h2 h3 h4 h5 h6 ul ol li dl dt dd table thead tbody tfoot tr th td caption colgroup col
strong em b i u s small big sub sup mark code pre blockquote cite q abbr address time data figure
figcaption area map ins del kbd samp var wbr slot center font class id name type value href src
srcset sizes alt width height action method enctype target rel role content charset property
http equiv for placeholder required disabled checked selected readonly multiple maxlength min max
step pattern autocomplete autofocus autocapitalize autoplay controls loop muted playsinline poster
preload crossorigin integrity async defer lang dir hidden tabindex spellcheck translate inputmode
novalidate list size rows cols wrap accept colspan rowspan scope headers media res kind open
start loading decoding allow allowfullscreen frameborder scrolling sandbox download onclick aria
expanded labelledby describedby pressed current haspopup live busy text password email search
checkbox radio submit reset file number tel url date image color range stylesheet prefetch
preconnect canonical next prev icon shortcut manifest alternate dns noopener noreferrer nofollow
presentation tooltip popover modal dropdown collapse tab tabpanel tablist alert status menuitem
navigation banner listbox get post put patch delete head options GET POST PUT PATCH DELETE`;

const LIBRARIES = `container fluid row xs sm md lg xl offset push pull btn default primary success
info warning danger block inline control group addon navbar brand toggle right left top bottom
fixed static inverse pills tabs justified stacked breadcrumb pagination pager badge jumbotron page
thumbnail dismissible bar striped active animated object heading item panel well close backdrop
fade in out show hide visible print sr only clearfix muted uppercase lowercase nowrap justify
responsive bordered hover condensed circle rounded divider caret carousel inner indicators
glyphicon bg mt mb ml mr mx my pt pb pl pr px py m d flex grid card focus help feedback has error
dismiss ride slide spy parent placement trigger fa fas far fab fal fw spin pulse heart o star
retweet bookmark share plus minus check times remove user users eye comment comments camera film
photo play pause bars cog gear bell envelope upload trash edit pencil flag ban lock unlock globe
home th sign chevron angle arrow thumbs up down external copy clipboard folder vjs big centered
portrait lazy swiper js css`;

const ROUTES = `c q t n v viewport album albums collection collections creator explore new hot best
autocomplete add create update save saved unsave like likes liked unlike repost reposts reposted
unrepost follow follows followed following follower followers unfollow subscribe subscribed
subscription subscriptions feed favorite favorites favourite favourites ajax request count total
posts all report view views login logout register settings account profile notification
notifications message messages premium session set privacy terms dmca faq contact disclaimer thumb
api json errors msg check store confirm ok true false null result results response code token csrf ids guid uuid is can
not by description tag tags avatar cover images videos owner me own added removed created deleted
updated private public need logged guest needAccount dialogModal infos username front back blur
box player infinite scroll main app libraries XMLHttpRequest`;

/** A function, so that the release bundle drops these lists with the rest of the tool. */
export function builtinWords(): ReadonlySet<string> {
  return new Set([...[HTML, LIBRARIES, ROUTES].join(" ").split(/\s+/), ...SITE_PAGES]);
}
