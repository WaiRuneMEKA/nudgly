import { useParams } from 'react-router'
import { ItemEditor } from './ItemEditor'

/** For a new item, or to change one. */
export function ItemFormPage() {
  const { id } = useParams()
  return <ItemEditor id={id} />
}
