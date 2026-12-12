import type { CubeCase } from '~/utils/case-data'
import type { DiagramData } from '~/utils/diagram'
import type { StudyBox } from '~/utils/annotations'
// @ts-ignore Pure move analysis, also exercised by Node verification.
import { autoMarkings, moveTokens } from '../lib/algorithm-markings.js'
const box=(id:string,kind:StudyBox['kind'],title:string,body:string,moves=''):StudyBox=>({id,kind,title,body,moves})
// Independently authored practice prompts, derived from move sequences and cube
// geometry. They are companion notes, not transcriptions of the source guides.
const f2lTips:Record<string,string>={
 'Easy inserts':'Follow the two matching pieces through the insertion. Check their side colors against the destination centers before moving.',
 'Disconnected pairs':'First predict where the corner and edge meet. Pause there during slow practice, then continue into the insertion without changing your hold.',
 'Corner in slot':'Watch what the first extraction does to the edge. A corner already in a slot is useful only if its orientation and matching edge can be connected.',
 'Edge in slot':'Inspect the corner before extracting the edge. A rotation changes your reference faces; it does not turn an individual piece within its slot.',
 'Connected pairs':'Touching pieces are not always a solved pair. Compare their side stickers and track whether the next move separates or aligns them.',
 'Both pieces in slot':'Identify the orientations before extracting anything. Use the cross as your reference while checking that the final insertion solves both pieces.',
 'Edge in wrong slot':'Name both the occupied slot and the destination. During the extraction, track the displaced piece as well as your target pair.',
 'Corner in wrong slot':'Locate the white sticker on the trapped corner. Predict its position after the opening move before searching for the matching edge.'
}
function recognition(item:CubeCase,diagram?:DiagramData):StudyBox{
 const faces=diagram?.faces||item.diagram?.faces
 if(item.set==='OLL'&&faces){
  const top=faces.U.filter(c=>c==='U').length
  const side=['F','R','B','L'].map(f=>`${f}: ${faces[f as 'F'].slice(0,3).filter(c=>c==='U').length}`).join(' · ')
  return box('recognition','recognition','Read the yellow stickers',`This diagram has ${top} yellow top stickers. Yellow side-strip counts: ${side}. Match their positions as well as the totals; counts alone do not identify an OLL case.`)
 }
 if(item.set==='PLL'&&faces){
  const names={F:'front',R:'right',B:'back',L:'left'}, bars:string[]=[],headlights:string[]=[]
  for(const face of ['F','R','B','L'] as const){const row=faces[face].slice(0,3);if(row[0]===row[2]){headlights.push(names[face]);if(row[0]===row[1])bars.push(names[face])}}
  return box('recognition','recognition','Bars & headlights in this view',`Three-sticker bars: ${bars.join(', ')||'none'}. Matching corner headlights: ${headlights.join(', ')||'none'}. These refer to the original face labels, before a camera orbit. Compare the remaining edge colors before choosing the algorithm.`)
 }
 return box('recognition','recognition','Track this pair',f2lTips[item.group]||'Match the starting pieces to your diagram and follow them through each group of moves.')
}
export function caseStudyBoxes(item:CubeCase,algorithm=item.algorithm,diagram?:DiagramData):StudyBox[]{
 const tokens=moveTokens(algorithm) as string[], marks=autoMarkings(algorithm,item.set) as {label:string;start:number;end:number}[]
 const result=[recognition(item,diagram)]
 if(item.keyhole)result.push(box('working-slot','warning',item.keyhole.condition,item.description||''),box('bottom-restore','tip','Restore the bottom layer',`Keep blue in front. Apply ${item.keyhole.bottomTurn}, do the insertion, then undo the D adjustment. Verify every completed pair afterward.`,item.algorithm))
 const sexy=marks.find(m=>m.label.includes('Sexy')),sledge=marks.find(m=>m.label.includes('Sledge')||m.label.includes('Hedge'))
 if(sexy)result.push(box('sexy','fingertrick',`${sexy.label} rhythm`,'Practice this marked group by itself. Alternate the side-layer turns with small top-layer flicks, keeping the supporting hand steady. Then join it to the moves immediately before and after it.',tokens.slice(sexy.start,sexy.end).join(' ')))
 if(sledge)result.push(box('sledge','fingertrick',`${sledge.label}: plan the front turns`,'Rehearse the four moves slowly and choose fingers for both front-layer turns before speeding up. Check your finishing grip against the next move.',tokens.slice(sledge.start,sledge.end).join(' ')))
 if(tokens.some(t=>/^U2/.test(t)))result.push(box('double-flick','fingertrick','U2 double flick','Try an index-then-middle double flick when your grip allows it. U2 and U2′ reach the same cube state; the prime can record your preferred execution direction. Practice the transition into the following move.','U2'))
 if(tokens.some(t=>/^M/.test(t)))result.push(box('slice','fingertrick','M-slice control','Isolate the M/U passage before joining the full algorithm. Keep the outer layers aligned and choose a consistent hand for the slice turns. Changing hands does not automatically mean replacing each M with its inverse.'))
 if(tokens.some(t=>/^[urfdlb]|^[URFDLB]w/.test(t)))result.push(box('wide','tip','Wide turns move two layers','Lowercase face moves turn the outer face and its neighboring slice together. Keep the two layers aligned, then release the inner layer before a single-face turn.'))
 if(item.set==='F2L'){
  result.push(box('insert','tip','Separate the setup from the insertion','Read ( ) as a marked setup or trigger and [ ] as an insertion. Track where the pair becomes joined. The automatic groups are editable: mark the boundaries that match your own solution.'))
  if(item.reference?.tags?.length)result.push(box('keyhole','tip','Keyhole opportunity','Check whether the required working slot is still unsolved before trying a keyhole solution. Restore any temporary D-layer adjustment and confirm that earlier pairs remain intact.'))
  if(item.reference?.solutions?.some(s=>s.condition))result.push(box('open-slot','warning','Check the open-slot condition','A shorter alternative may use space in another slot. Read the condition beside that specific solution before using it on a cube with three solved pairs.'))
 }else if(item.set==='OLL')result.push(box('grip','fingertrick','Finish ready for PLL','Aim for a comfortable front-thumb grip at the start and finish. Learn the final trigger together with the next recognition pause so your hands do not block the side stickers.'))
 else if(item.set==='PLL')result.push(box('auf','tip','Include the final AUF','Practice the last few algorithm moves together with U, U′ or U2 when alignment is needed. Verify all four side faces before stopping your solve.'))
 if(!result.some(b=>b.kind==='fingertrick'))result.push(box('grip','fingertrick','Choose the grip before the first move','Perform one slow repetition and note any hand repositioning. Mark a planned regrip with * instead of hesitating at the same point on every attempt.'))
 return result
}
const triggerBoxes=()=>[
 box('sexy','fingertrick','Sexy','Four moves form a reusable trigger. Learn the group as a short rhythm, then recognize it inside longer algorithms.',"R U R' U'"),
 box('sledge','fingertrick','Sledge','The sledgehammer combines right and front turns. Practice the two front turns and your finishing grip as one connected sequence.',"R' F R F'"),
 box('hedge','fingertrick','Hedge','Hedgeslammer reverses the sledgehammer sequence. Keep its front-turn order distinct from Sledge.',"F R' F' R"),
 box('left-sexy','fingertrick','Left Sexy','Mirror the hand roles as well as the move directions. Start slowly with the right hand supporting the cube.',"L' U' L U")
]
export function sectionStudyBoxes(guide:string,id:string):StudyBox[]{
 if(guide==='f2l'&&id==='keyhole')return [box('keyhole-condition','warning','Keep one working slot unfinished','A corner keyhole needs a different unfinished middle edge; an edge keyhole needs a different unfinished bottom corner. Read the exact condition on each study before trying it during a solve.'),box('keyhole-fingers','fingertrick','D, insert, undo D','Practice the two bottom-layer turns together with the insertion. Keep your front face fixed and plan a ring-finger push or pull for D so you can finish without a cube rotation.')]
 if(guide==='f2l'&&id==='lessons')return [
  box('standard','tip','Standard F2L solutions','Recognize the corner-edge relationship, make a matching pair in the top layer, and insert it while preserving the cross.'),
  box('back','tip','Back-slot practice','Learn one back insertion at a time. Name its slot before turning and keep the front of the cube fixed while following the pair.'),
  box('extra','tip','Compare alternative solutions','Try alternatives on the same setup. Compare pauses, rotations and disruption to other pairs as well as move count.'),
  box('trapped','recognition','Pieces in occupied slots','Locate both target pieces before extracting either. Predict which opening move releases a piece without losing track of the other.'),
  box('keyhole','tip','Use an available working slot','An unsolved slot can provide room for a keyhole solution. Check every condition and undo any temporary alignment of the bottom layer.'),
  box('fundamentals','tip','Build a repeatable routine','Recognize, plan, execute, then check. Reduce pauses before trying to increase turning speed.')
 ]
 if(id==='key'||(guide==='oll'&&id==='cover'))return [
  box('brackets','tip','(Setup), [insert], bold & *','Parentheses group moves; square brackets identify an insertion. Bold can mark a memorized sequence. An asterisk records a planned regrip. Use Edit move markings on any case or F2L slot solution.'),
  ...triggerBoxes(),
  box('direction','fingertrick','U2 or U2′','Both perform a half turn and give the same sticker state. A directional mark can help you remember which hand and flick direction you prefer.','U2 U2\'')
 ]
 if(guide==='oll'&&id==='easy')return triggerBoxes()
 if(guide==='f2l'&&id==='edge-rotation')return [box('eo','tip','Rotation and edge orientation','Orbiting the camera changes the view only. A physical y rotation changes the front face, while the edge stays in its slot. Study the complete setup to see which move changes the edge relationship.'),box('turns','fingertrick','Rehearse F and f separately','F turns one layer; f turns two. Practice each slowly and compare the resulting piece positions before using a rotation-free alternative.','F f')]
 if(guide==='f2l'&&id==='prevention')return [box('lookahead','tip','Watch the next extraction','During a slow solve, track an edge trapped in an unsolved slot while finishing your current pair. Predict its next location without changing the current algorithm.'),box('preserve','warning','Keep solved work intact','After trying a different extraction, check the cross and all previously solved pairs. A convenient target-pair result alone does not establish that the alternative is usable.')]
 if(guide==='pll'&&id==='edge-notes')return [box('u-perms','tip','Choose your U-perm','Try the R/U and M/U styles from the same legal setup. Compare execution consistency, recognition angle, and the final alignment.'),box('m-hands','fingertrick','Find your M/U hand rhythm','Choose a slice hand and coordinate the top turns with the other fingers. Test a complete alternative algorithm before switching execution styles; do not invert isolated moves.')]
 if(guide==='pll'&&id==='t-ra')return [box('compare','recognition','Compare more than headlights','Open the T and Ra diagrams below. Compare the bar locations and the colors next to the matching corners, using the same labeled front face.'),box('drill','tip','Alternate the two setups','Practice a short mixed set of T and Ra rather than repeating just one. Say the distinguishing cue before beginning each algorithm.')]
 if(guide==='pll'&&id==='n-j')return [box('corners','recognition','Read the corner arrangement','Compare Na and Jb below. The position of a bar is only one cue; inspect the corner relationship around the remaining sides before committing.'),box('drill','tip','Mix recognition angles','Turn the entire cube between repetitions, then rematch the algorithm’s original holding angle. A camera orbit does not rewrite the algorithm.')]
 if(guide==='pll'&&id==='blocks')return [box('block','recognition','Map the blocks','Compare the matching corner-edge blocks in Aa, Ab and V. Look beyond the most obvious block and describe what the remaining corners must do.')]
 if(id==='calendar'||id==='schedules')return [box('practice','tip','Use three short passes','Recognize without turning, execute slowly, then mix the case with ones already learned. Adjust the daily tasks below to fit the cases that still cause pauses.'),box('review','fingertrick','Review the joins between triggers','A pause often occurs between familiar groups. Mark that boundary and rehearse the last move of one group with the first move of the next.')]
 if(guide==='f2l'&&id==='wrong-edge')return [box('angle','tip','The diagram’s y2 view','Some source diagrams look from the back. Their setup still begins with blue in front. Use Restore guide angle to recover the printed viewpoint, and the solution’s Starting angle control for its initial rotation.')]
 return []
}
