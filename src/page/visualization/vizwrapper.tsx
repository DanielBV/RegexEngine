import React from 'react';

import Viz from 'viz.js';
const { Module, render } = require('viz.js/full.render.js');

interface VizWrapperProps {
    dot: string;
    // Optional: called with the Graphviz error message when the diagram can't be drawn, and with null when it is.
    onError?: (message: string | null) => void;
}

interface VizWrapperState {
    element: React.ReactNode | null;
    scale?: number;
}

export class VizWrapper extends React.Component<VizWrapperProps, VizWrapperState>{

  wrapperRef: React.RefObject<HTMLDivElement>;

  constructor(props: VizWrapperProps) {
    super(props);
    this.state = {element: null};
    this.wrapperRef = React.createRef();
  }

  componentDidMount() {
    this.renderElement();
  }

  componentDidUpdate(prevProps: VizWrapperProps, prevState: VizWrapperState) {
    if (prevProps.dot !== this.props.dot) {
      this.renderElement();
    }
  }

  renderElement() {
    const me = this;
    var viz = new Viz({ Module, render });
    viz.renderSVGElement(this.props.dot)
    .then(function(element: SVGSVGElement) {
      const e = me.wrapperRef.current as HTMLDivElement;
      if (e.children.length > 0) e.removeChild(e.children[0]);
      e.appendChild(element);
      if (me.props.onError) me.props.onError(null);
    })
    .catch((error: any) => {
      console.error(error);
      if (me.props.onError) me.props.onError(error && error.message ? String(error.message) : String(error));
    });
  }

    render() {

        return <div id="diagramWrapper" >
          <div id="vizwrapper"  ref={this.wrapperRef} style={{ width:`${100*(this.state.scale as number)}%`}}>
            {this.state.element}
          </div>
          </div>
    }
}
