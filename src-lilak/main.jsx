import './strings.js'
import { createRoot } from 'react-dom/client'
import { RackService } from 'racklist'
import 'racklist/rack.css'
import './reports.css'
import def from './def.jsx'

// The whole service is its declaration (def.jsx); the document is made by the backend.
createRoot(document.getElementById('root')).render(<RackService def={def} />)
