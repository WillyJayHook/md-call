// Fixed seed keeps the landscape still when the window is resized.
export function landscape(canvas){
  let seed=976
  const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296)
  const c=canvas.getContext('2d'),w=canvas.width,h=canvas.height
  function wash(y,end,colors){
    const g=c.createLinearGradient(0,y,0,end)
    colors.forEach((v,i)=>g.addColorStop(i/(colors.length-1),v))
    c.fillStyle=g;c.fillRect(0,y,w,end-y)
  }
  wash(0,638,['#7dbbb9','#ccdfc9','#ffdeac','#ffb18b'])
  const sun=c.createRadialGradient(390,360,61,390,360,470)
  sun.addColorStop(0,'#ffecb3');sun.addColorStop(1,'#ffcc9600')
  c.fillStyle=sun;c.fillRect(0,0,w,638)
  c.fillStyle='#fffee2';c.beginPath();c.arc(390,360,63,0,Math.PI*2);c.fill()
  for(let i=0;i<130;i++){
    const x=rand()*w,y=100+rand()*350
    c.fillStyle='rgba(255,244,209,.13)';c.beginPath()
    c.ellipse(x,y,rand()*210,rand()*4,-.01,0,7);c.fill()
  }
  function pine(x,y,size){
    c.beginPath();c.moveTo(x,y-size)
    for(const dir of [1,-1]){
      for(let j=1;j<=16;j++){
        const k=dir>0?j:17-j
        c.lineTo(x+dir*size*k*(.006+rand()*.007),y-size+size*k/16)
        c.lineTo(x+dir*size*k*.004,y-size+size*k/16)
      }
    }
    c.fill()
  }
  function ridge(color,points,bottom,trees=0,rough=1){
    const path=[]
    function segment(x,y,end,v){
      if(end-x<3){path.push([x,y]);return}
      const mid=(end+x)/2,high=(y+v)/2+(rand()-.5)*Math.pow(end-x,.71)*rough
      segment(x,y,mid,high);segment(mid,high,end,v)
    }
    const step=w/(points.length-1)
    points.slice(1).forEach((v,i)=>segment(i*step,points[i],(i+1)*step,v))
    c.fillStyle=color;c.beginPath();c.moveTo(0,bottom)
    for(const [x,y] of path)c.lineTo(x,y)
    c.lineTo(w,points.at(-1))
    c.lineTo(w,bottom)
    for(let x=w;x>0;x-=10)c.lineTo(x,bottom+Math.sin(x*.09)*1.3+Math.sin(x*.023)*2)
    c.fill()
    if(trees)for(const [x,y] of path)if(y<bottom-5)pine(x,y+5,trees*(.15+rand()**3))
  }
  ridge('#dfaa85',[384,421,475,444,493,415,355,414,295,389,328],638,0,1.8)
  ridge('#a79985',[363,430,503,540,505,472,405,455,401,380,341],638,0,1.45)
  ridge('#688988',[423,478,519,569,542,514,535,470,446,398,370],638,0,.85)
  ridge('#447777',[440,514,574,598,615,566,533,485,398],638,22,.55)
  ridge('#235758',[463,559,611,634,637,613,579,511,464],638,42,.35)
  wash(638,1000,['#f6ce9e','#90b4a1','#437b78','#144448'])
  c.save();c.translate(0,1276);c.scale(1,-1);c.globalAlpha=.38
  c.drawImage(canvas,0,276,w,362,0,276,w,362);c.restore()
  for(let i=0;i<2400;i++){
    const x=rand()*w,y=rand()*362
    c.fillStyle=Math.abs(x-385)<rand()*(60+y*.56)?'#ffefbb66':rand()>.5?'#e1efd32a':'#16444822'
    c.fillRect(x,638+y,rand()*55,rand()*3)
  }
  ridge('#153f43',[544,615,676,694,694,694,665,556,539],694,100,.32)
  ridge('#0d3338',[585,736,791,791,791,791,766,704,568],791,122,.24)
  ridge('#092932',[704,845,939,1000,1000,1000,943,823,742],1000,202,.55)
  c.fillStyle='#092932'
  for(const [x,y,s] of [[43,835,466],[135,890,380],[1270,934,356],[1370,885,518]])pine(x,y,s)
  c.strokeStyle='#234745';c.lineWidth=3
  for(const [x,y,s] of [[935,270,19],[995,225,12],[1030,274,10],[1090,245,8],[884,239,9]]){
    c.beginPath();c.moveTo(x-s,y-s*.45);c.quadraticCurveTo(x-3,y-5,x,y+3);c.quadraticCurveTo(x+6,y-7,x+s,y-s*.28);c.stroke()
  }
  const pixels=c.getImageData(0,0,w,h)
  for(let i=0;i<pixels.data.length;i+=4){
    const n=(rand()-.5)*13
    for(let j=0;j<3;j++)pixels.data[i+j]+=n
  }
  c.putImageData(pixels,0,0)
}
