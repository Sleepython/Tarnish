const key = 'silver:device'
export function deviceId() {
  let id = localStorage.getItem(key)
  if (!id || !/^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i.test(id)) {
    id = crypto.randomUUID()
    localStorage.setItem(key, id)
  }
  return id
}
